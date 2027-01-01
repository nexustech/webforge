import { CANVAS_EVEN_SECTIONS } from "@webforge/engine/puck-dom";
import type {
  CollectionId,
  MediaId,
  NodeDoc,
  PageEntry,
  PageId,
  SharedSectionId,
  SiteDoc,
} from "@webforge/model";
import { DEFAULT_THEME, eachNode, newCollection } from "@webforge/model";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { unusedCssRules } from "@webforge/site-check";
import {
  type ComponentLibrary,
  renderNodesToHtml as renderNodesToHtmlMock,
  siteLibrary,
} from "@webforge/site-components";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import {
  type CanvasCssRequest,
  type CanvasCssResult,
  canvasChannels,
} from "../../shared/ipc/canvas.js";
import { starterSite } from "../../shared/starter-site.js";
import { insertPost } from "../site/index.js";
import { sessionWith } from "../testing/fixtures.js";
import { stubFrames } from "../testing/frames.test-helper.js";
import { createEditorSession } from "./editor-session.js";
import {
  classesOfHtml,
  connectSiteCss,
  createSiteCssStatus,
  SITE_CSS_DEBOUNCE_MS,
  SITE_CSS_RETRY_DELAYS_MS,
  siteClasses,
  siteSelectors,
} from "./site-css.js";
import { endThemePreview, previewTheme } from "./theme-preview.js";

// Counts the lists of nodes rendered to collect classes, to tell a list kept from one collected
// again (#1956).
vi.mock("@webforge/site-components", async (original) => {
  const actual = await original<typeof import("@webforge/site-components")>();
  return { ...actual, renderNodesToHtml: vi.fn(actual.renderNodesToHtml) };
});
const renderNodesToHtml = vi.mocked(renderNodesToHtmlMock);

/**
 * The starter site with two shared sections, Hours and Map, and on its home page a copy of Hours
 * and the section `hours` has: an advanced class and a px top only it uses (6.8, #1956). Map, which
 * no page shows, has a class of its own too.
 */
function siteWithShared(hours: Record<string, unknown> = {}): SiteDoc {
  const site = structuredClone(starterSite());
  const section = (id: string, props: Record<string, unknown>): NodeDoc => ({
    type: "Section",
    props: { id, content: [], ...props },
  });
  site.sharedSections[HOURS] = {
    id: HOURS,
    name: "Hours",
    section: section("hours", {
      advanced: { className: "hours-box" },
      padding: { top: 13 },
      ...hours,
    }),
  };
  site.sharedSections[MAP] = {
    id: MAP,
    name: "Map",
    section: section("map", { advanced: { className: "map-box" } }),
  };
  site.pages[site.homePageId]?.doc.content.push({
    type: "SharedSectionCopy",
    props: { id: "copy", sharedSectionId: HOURS },
  });
  return site;
}
const HOURS = "shared-hours" as SharedSectionId;
const MAP = "shared-map" as SharedSectionId;

/** What a Latest posts draws its posts' cards with: the picture, the date, the title and its link. */
const CARDS = [
  "site-post-card",
  "aspect-[3/2]",
  "object-cover",
  "text-small",
  "text-h4",
  "link-hover",
  "link",
  "text-center",
];

/** A Blog with the id `id`, its design a post's tags. */
const blogCollection = (id: CollectionId) =>
  newCollection({
    id,
    preset: "blog",
    name: "Blog",
    folder: "blog",
    labels: { date: "Date", summary: "Summary", picture: "Picture", tags: "Tags" },
    design: { before: [], after: [{ type: "PostTags", props: { id: "tags" } }] },
  });

/**
 * The canvas styled for `site`: the compiles it asks for, answered one by one with `reply`. Unless
 * `collect` is false, every page's classes are collected first, as they are soon after it starts
 * (#895); the starter site's other page has no classes its home page lacks, so that asks for no
 * more.
 */
function setup(
  answer: (n: number) => CanvasCssResult = (n) => ({
    status: "compiled",
    css: `.css${n}{}`,
    bodyClass: "bg-base-100",
  }),
  { site = starterSite(), collect = true }: { site?: SiteDoc; collect?: boolean } = {},
) {
  const session = sessionWith(site);
  const engine = createFakeEngine();
  const answers: ((result: CanvasCssResult) => void)[] = [];
  const compile = vi.fn(
    (_request: CanvasCssRequest) =>
      new Promise<CanvasCssResult>((resolve) => {
        answers.push(resolve);
      }),
  );
  const status = createSiteCssStatus();
  const drawn = createStore<readonly string[]>(() => []);
  const styledWith = vi.fn<(classes: ReadonlySet<string>) => void>();
  const stop = connectSiteCss(engine, session, compile, status, {
    classes: drawn,
    styledWith,
  });
  // A list a tick (#895): every one, until the whole site is collected.
  if (collect) vi.runAllTimers();
  /** Answers request `n` (0-based) and lets the promise settle. */
  const reply = async (n: number) => {
    answers[n]?.(answer(n));
    await Promise.resolve();
    await Promise.resolve();
  };
  const edit = (label: string, recipe: (draft: SiteDoc) => void) => {
    session.history.run(label, recipe);
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);
  };
  return { session, engine, compile, stop, reply, edit, status, drawn, styledWith };
}

/** For a site none of whose own components drew anything. */
const NOTHING_DRAWN = {
  classes: createStore<readonly string[]>(() => []),
  styledWith: () => undefined,
};

/** A compile that failed, and whether another try may pass (#2595). */
const failed = (retry: boolean): CanvasCssResult => ({ status: "failed", retry });

/** The props of the first Heading of the page `pageId`, the home page by default. */
const firstHeading = (draft: SiteDoc, pageId: PageId = draft.homePageId) => {
  const section = draft.pages[pageId]?.doc.content[0];
  return (section?.props.content as { props: Record<string, unknown> }[] | undefined)?.[0]?.props;
};

describe("classesOfHtml", () => {
  it("reads class names as React escapes them, as the export does (2.9)", () => {
    expect(
      classesOfHtml(
        '<div class="grid [&amp;&gt;*:first-child]:col-span-2 [&amp;_p+p]:mt-4 [content:&quot;a&quot;]">',
      ),
    ).toEqual(["grid", "[&>*:first-child]:col-span-2", "[&_p+p]:mt-4", '[content:"a"]']);
  });
});

describe("siteClasses", () => {
  it("collects the classes of every page, the Header and the Footer", () => {
    const session = sessionWith();

    const classes = siteClasses(session.history.document.getState(), session);

    expect(classes).toContain("site-section");
    expect(classes).toContain("site-heading");
    expect(classes).toContain("navbar");
    expect(classes).toEqual([...new Set(classes)].sort());
  });

  it("collects the classes typed for one of the site's own components, as they change (C4)", () => {
    const card = testComponent("pricecard0000000", { place: "section" });
    const site = structuredClone(starterSite());
    site.components[card.id] = card;
    const typed = testNode(card.type, "card", { advanced: { className: "bg-amber-200" } });
    site.pages[site.homePageId]?.doc.content.push(typed);
    const session = sessionWith(site);
    expect(siteClasses(session.history.document.getState(), session)).toContain("bg-amber-200");

    session.history.run("Changed its classes", (draft) => {
      const node = draft.pages[draft.homePageId]?.doc.content.at(-1);
      if (node !== undefined) node.props.advanced = { className: "lg:hidden" };
    });
    const classes = siteClasses(session.history.document.getState(), session);
    expect(classes).toContain("lg:hidden");
    expect(classes).not.toContain("bg-amber-200");
  });

  it("collects the page's text colour for a box over a picture, on the devices it's drawn on (#2965)", () => {
    const site = structuredClone(starterSite());
    site.pages[site.homePageId]?.doc.content.push(
      testNode("Faq", "questions", {
        ...siteLibrary.components.Faq?.defaults,
        backgroundImage: { mediaId: "shop" },
        overlayColor: "neutral",
        lookColor: { $responsive: { mobile: "primary", desktop: "default" } },
      }),
    );
    const session = sessionWith(site);

    expect(siteClasses(session.history.document.getState(), session)).toContain(
      "md:text-base-content",
    );
  });

  it("collects the text's colour on a Background, and what goes with it, on its devices (#2974)", () => {
    const site = structuredClone(starterSite());
    const pale = testNode("Accordion", "questions", {
      ...siteLibrary.components.Accordion?.defaults,
      lookBackground: "accent-100",
    });
    site.pages[site.homePageId]?.doc.content.push(
      testNode("Section", "band", {
        content: [pale],
        lookBackground: { $responsive: { mobile: "default", desktop: "primary" } },
        lookHoverColor: "neutral",
      }),
    );
    const session = sessionWith(site);

    const classes = siteClasses(session.history.document.getState(), session);
    for (const name of [
      "md:text-primary-content!",
      "md:wf-links-as-text",
      "hover:text-neutral-content!",
      "hover:wf-links-as-text",
      // The pale Accordion's own, which the theme's CSS works out.
      "text-(--wf-on-accent-100)!",
    ]) {
      expect(classes).toContain(name);
    }
  });

  it("collects a button's on a Background, and the joined Header's, which its section gives (#2979)", () => {
    const link = { kind: "url", href: "https://example.com/" };
    const siteWith = (background: string) => {
      const site = structuredClone(starterSite());
      const page = site.pages[site.homePageId];
      const header = site.layout.header.find(({ type }) => type === "Header");
      if (page === undefined || header === undefined) throw new Error("No page or Header");
      Object.assign(header.props, { background, button: true, buttonLink: link });
      const button = testNode("Button", "book", {
        ...siteLibrary.components.Button?.defaults,
        link,
        style: "outline",
      });
      page.doc.content.unshift(
        testNode("Section", "first", { content: [button], lookBackground: "accent" }),
      );
      return site;
    };
    const classesOf = (background: string) => {
      const session = sessionWith(siteWith(background));
      return siteClasses(session.history.document.getState(), session);
    };

    const inSection = ["wf-on-ground", "[--wf-ink:var(--color-accent-content)]"];
    const inHeader = inSection.map((name) => `not-in-data-scrolled:${name}`);
    expect(classesOf("section")).toEqual(expect.arrayContaining([...inSection, ...inHeader]));
    const apart = classesOf("page");
    expect(apart).toEqual(expect.arrayContaining(inSection));
    expect(apart).not.toContain(inHeader[0]);
  });

  it("collects an Icon's colour anew as its section's Background, or its own, changes (#3009)", () => {
    const site = structuredClone(starterSite());
    const icon = testNode("Icon", "icon", { ...siteLibrary.components.Icon?.defaults });
    const page = site.pages[site.homePageId];
    if (page === undefined) throw new Error("No page");
    page.doc.content = [testNode("Section", "first", { content: [icon] })];
    const session = sessionWith(site);
    const collected = () => siteClasses(session.history.document.getState(), session);
    const change = (id: string, lookBackground: string) =>
      session.history.run("test", (draft) => {
        for (const { node } of eachNode(draft.pages[site.homePageId]?.doc.content ?? [])) {
          if (node.props.id === id) node.props.lookBackground = lookBackground;
        }
      });
    expect(collected()).toContain("text-primary");
    change("first", "primary");
    expect(collected()).not.toContain("text-primary");
    expect(collected()).toContain("print:text-primary");
    change("icon", "accent");
    expect(collected()).toContain("text-accent-content");
    change("icon", "base-100");
    expect(collected()).toContain("text-primary");
  });

  it("collects a Hero's words anew as its Text colour is chosen and cleared (#3076)", () => {
    const site = structuredClone(starterSite());
    const page = site.pages[site.homePageId];
    if (page === undefined) throw new Error("No page");
    page.doc.content = [
      testNode("Hero", "hero", {
        ...siteLibrary.components.Hero?.defaults,
        variant: "background",
      }),
    ];
    site.layout = { ...site.layout, header: [], footer: [] };
    const session = sessionWith(site);
    const collected = () => siteClasses(session.history.document.getState(), session);
    const choose = (lookColor: string) =>
      session.history.run("test", (draft) => {
        const [hero] = draft.pages[site.homePageId]?.doc.content ?? [];
        if (hero !== undefined) hero.props.lookColor = lookColor;
      });
    expect(collected()).toContain("text-neutral-content");
    choose("accent");
    expect(collected()).toContain("text-accent!");
    expect(collected()).not.toContain("text-neutral-content");
    choose("default");
    expect(collected()).toContain("text-neutral-content");
  });

  it("collects the classes the canvas puts in one of the site's own components (#2163)", () => {
    const card = testComponent("photocard0000000", {
      place: "section",
      fields: {
        photo: { kind: "media", label: "Photo" },
        blurb: { kind: "richtext", label: "Blurb" },
      },
      defaults: { blurb: "" },
    });
    const site = structuredClone(starterSite());
    site.components[card.id] = card;
    const blurb = '<p><span class="bg-secondary/30">Open</span></p>';
    site.pages[site.homePageId]?.doc.content.push(testNode(card.type, "card", { blurb }));
    const session = sessionWith(site);

    const classes = siteClasses(session.history.document.getState(), session);
    // A highlight in its text, and the hint an empty picture shows.
    expect(classes).toContain("bg-secondary/30");
    expect(classes).toContain("border-dashed");
  });

  it("collects an Image's classes as the canvas shows it, with or without its picture (#371)", () => {
    const session = sessionWith();
    session.history.run("Added Images", (draft) => {
      const section = draft.pages[draft.homePageId]?.doc.content[0];
      const content = section?.props.content;
      if (!Array.isArray(content)) throw new Error("no section");
      content.push(
        { type: "Image", props: { id: "empty", width: "small", alignment: "centre" } },
        {
          type: "Image",
          props: { id: "placed", image: { mediaId: "photo" }, width: "large", alignment: "right" },
        },
      );
    });

    const classes = siteClasses(session.history.document.getState(), session);

    // The hint's frame and the empty Image's width; the placed Image's picture, width and
    // alignment, whatever its image (one not in Media here).
    expect(classes).toEqual(
      expect.arrayContaining([
        "site-image",
        "aspect-video",
        "max-w-xs",
        "h-auto",
        "max-w-2xl",
        "ml-auto",
      ]),
    );
  });

  it("collects an image's classes with and without it, styled before it changes (#371)", () => {
    const session = sessionWith();
    session.history.run("Added Gallery", (draft) => {
      const content = draft.pages[draft.homePageId]?.doc.content[0]?.props.content;
      if (!Array.isArray(content)) throw new Error("no section");
      content.push({
        type: "Image",
        props: { id: "placed", image: { mediaId: "photo" }, width: "full", alignment: "centre" },
      });
      draft.pages[draft.homePageId]?.doc.content.push({
        type: "Gallery",
        props: {
          id: "gallery",
          images: [{ type: "GalleryImage", props: { id: "g1", image: { mediaId: "photo" } } }],
        },
      });
    });

    const classes = siteClasses(session.history.document.getState(), session);

    // Only placed images here, yet an empty Image's hint and an empty gallery square are styled
    // at once when one shows: a picture removed, or a gallery image added.
    expect(classes).toEqual(
      expect.arrayContaining(["h-auto", "aspect-video", "block", "bg-base-200"]),
    );
  });

  it.each([
    ["Latest posts as cards", { type: "LatestPosts", props: { id: "it", title: "News" } }, CARDS],
    [
      "Latest posts as a list",
      { type: "LatestPosts", props: { id: "it", title: "News", variant: "list" } },
      ["site-post-row", "text-small", "text-h4", "link-hover", "link", "text-center"],
    ],
    [
      "Post tags",
      { type: "PostTags", props: { id: "it" } },
      ["site-post-tags", "badge", "badge-outline"],
    ],
    [
      "Share buttons",
      { type: "ShareButtons", props: { id: "it" } },
      ["btn", "btn-outline", "btn-sm"],
    ],
  ] satisfies [string, NodeDoc, string[]][])(
    "collects the classes of %s, alone on a site (#2955)",
    (_name, node, expected) => {
      const site = testSite([node]);

      expect(siteClasses(site, sessionWith(site))).toEqual(expect.arrayContaining(expected));
    },
  );

  it("adds every spacing class a handle can drag to, styled before the next compile (1.32)", () => {
    const session = sessionWith();

    const classes = siteClasses(session.history.document.getState(), session);

    expect(classes).toEqual(expect.arrayContaining(["pt-32", "md:max-lg:mb-24", "lg:pl-0"]));
  });

  it("adds a px top's room for a joined Header, which no safelist has (C4a, #1830)", () => {
    const session = sessionWith(starterSite());
    session.history.run("Changed Section space inside", (draft) => {
      const section = draft.pages[draft.homePageId]?.doc.content[0];
      if (section !== undefined) section.props.padding = { top: 40, bottom: 40 };
    });

    const classes = siteClasses(session.history.document.getState(), session);

    expect(classes).toContain("py-[40px]");
    expect(classes).toContain("pt-[calc(var(--wf-header-h)+40px)]");
  });

  it("adds a Whole screen Hero's height first on its page, which a page drawn alone lacks (#1489)", () => {
    const session = sessionWith(starterSite());
    const classes = siteClasses(session.history.document.getState(), session);

    expect(classes).toContain(
      "min-h-[max(28rem,calc(var(--wf-viewport-h,100svh)_-_var(--wf-above-h,calc(var(--wf-bar-h,0px)_+_var(--wf-header-h,0px)))))]",
    );
    expect(classes).toContain(
      "min-h-[calc(var(--wf-viewport-h,100svh)_-_var(--wf-above-h,var(--wf-bar-h,0px)))]",
    );
    expect(classes).toContain("[:root:has([data-wf-announcement]~main)_&]:[--wf-bar-h:2.25rem]");
  });

  it("collects a shared section's own classes, which a page holds only a copy of (#1956)", () => {
    const site = siteWithShared();

    const classes = siteClasses(site, sessionWith(site));

    expect(classes).toEqual(
      expect.arrayContaining([
        "hours-box",
        "pt-[13px]",
        "pt-[calc(var(--wf-header-h)+13px)]",
        // A shared section no page shows yet: its copy placed shows at once.
        "map-box",
      ]),
    );
  });

  it("collects again only a shared section that changed, the others kept (#1956)", () => {
    const site = siteWithShared();
    const session = sessionWith(site);
    siteClasses(session.history.document.getState(), session);
    renderNodesToHtml.mockClear();

    session.history.run("Changed Section space inside", (draft) => {
      const hours = draft.sharedSections[HOURS];
      if (hours !== undefined) hours.section.props.padding = { top: 21 };
    });
    const classes = siteClasses(session.history.document.getState(), session);

    const rendered = renderNodesToHtml.mock.calls.map(([nodes]) => nodes[0]?.props.id);
    // Hours alone, in each of the contexts classes are collected in.
    expect(new Set(rendered)).toEqual(new Set(["hours"]));
    expect(classes).toContain("pt-[21px]");
  });

  it("collects a colour field's own hex colours, which no safelist has (2.1)", () => {
    const session = sessionWith();
    session.history.run("Changed Heading colour", (draft) => {
      const heading = firstHeading(draft);
      if (heading !== undefined) {
        heading.advanced = { className: "bg-[#1f6feb] text-[#abcdef]/50" };
      }
    });

    const classes = siteClasses(session.history.document.getState(), session);

    expect(classes).toEqual(expect.arrayContaining(["bg-[#1f6feb]", "text-[#abcdef]/50"]));
  });

  it("collects every list again with another list of components, its nodes the same (#2158)", () => {
    // The list `listFor` answers; another once the site's components are said to change.
    let library: ComponentLibrary = siteLibrary;
    const session = createEditorSession(() => library, siteWithShared());
    const before = siteClasses(session.history.document.getState(), session);
    expect(before).toContain("pt-[13px]");
    const section = siteLibrary.components.Section;
    if (section === undefined) throw new Error("no Section");
    // A Section with no space fields, drawn with a class of its own.
    const { padding: _padding, ...fields } = section.fields;
    library = {
      components: {
        ...siteLibrary.components,
        Section: {
          ...section,
          fields,
          render: () => createElement("div", { className: "other-section" }),
        },
      },
    };

    // A change to the site that leaves every page's nodes the same objects.
    session.history.run("Renamed site", (draft) => {
      draft.settings.general.name = "Another name";
    });
    const after = siteClasses(session.history.document.getState(), session);

    expect(after).toContain("other-section");
    expect(after).not.toContain("pt-[13px]");
  });

  it("keeps the classes of elements hidden in Layers, which the canvas still shows (#142)", () => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const hidden: SiteDoc = {
      ...site,
      pages: {
        ...site.pages,
        [home.id]: {
          ...home,
          doc: {
            root: { props: {} },
            content: [{ type: "Hero", props: { id: "hero", title: "Hidden", hidden: true } }],
          },
        },
      },
    };
    const session = sessionWith(hidden);

    const classes = siteClasses(hidden, session);

    expect(classes).toContain("hero");
    expect(classes).toContain("hero-content");
  });
});

describe("connectSiteCss", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("compiles the site's classes at once and styles the canvas with the result", async () => {
    const { session, engine, compile, reply } = setup();

    expect(compile).toHaveBeenCalledWith({
      theme: session.history.document.getState().theme,
      candidates: siteClasses(session.history.document.getState(), session),
    });
    await reply(0);
    expect(engine.setSiteCss).toHaveBeenCalledWith(".css0{}", "bg-base-100");
  });

  it("recompiles only when the classes or the theme change, once the document is still", async () => {
    const { compile, edit } = setup();

    edit("Edited Heading text", (draft) => {
      const heading = firstHeading(draft);
      if (heading !== undefined) heading.text = "New words, same classes";
    });
    expect(compile).toHaveBeenCalledTimes(1);

    edit("Changed Heading size", (draft) => {
      const heading = firstHeading(draft);
      if (heading !== undefined) heading.size = "small";
    });
    expect(compile).toHaveBeenCalledTimes(2);

    edit("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });
    expect(compile).toHaveBeenCalledTimes(3);
    expect(compile).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: expect.objectContaining({ preset: "dark" }) }),
    );
  });

  it("shows a theme colour being dragged over the canvas's CSS, with no compile (5.30)", async () => {
    const { session, engine, compile, reply } = setup();
    await reply(0);
    const theme = session.history.document.getState().theme;
    const dragged = { ...theme, colors: { ...theme.colors, primary: { l: 0.6, c: 0.2, h: 30 } } };

    const frames = stubFrames();
    for (let step = 0; step < 5; step++) {
      previewTheme(session, dragged);
      frames.run();
      vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);
    }
    const shown = vi.mocked(engine.setThemePreviewCss).mock.lastCall?.[0] ?? "";
    expect(shown).toContain("--color-primary: oklch(60% 0.2 30)");
    // Nothing compiled for the drag: the document hasn't changed.
    expect(compile).toHaveBeenCalledTimes(1);

    // Escape: the site's own CSS again, at once, and still nothing compiled.
    endThemePreview(session, false);
    expect(engine.setThemePreviewCss).toHaveBeenLastCalledWith("");
    expect(compile).toHaveBeenCalledTimes(1);
  });

  it("moves the text's colour on a shade with a theme colour being dragged (#2974)", async () => {
    const { session, engine, compile, reply, edit } = setup();
    edit("Changed background", (draft) => {
      const [first] = draft.pages[draft.homePageId]?.doc.content ?? [];
      if (first === undefined) throw new Error("No section");
      first.props.lookBackground = "primary-300";
      draft.code.css = ".x { color: var(--wf-on-primary--accent); }";
    });
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);
    await reply(compile.mock.calls.length - 1);
    const frames = stubFrames();
    previewTheme(session, session.history.document.getState().theme);
    frames.run();
    const shown = vi.mocked(engine.setThemePreviewCss).mock.lastCall?.[0] ?? "";
    expect(shown).toContain("--wf-on-primary-300: oklch(");
    expect(shown).toContain("--wf-on-primary--accent: oklch(");
  });

  it("has the text's colour on the canvas's stripes too as a colour is dragged (#3017)", async () => {
    const { session, engine, compile, reply, edit } = setup();
    edit("Changed background", (draft) => {
      draft.theme.sections = { rhythm: "alternating" };
      draft.code.css = ".x { color: var(--wf-on-primary-o40--from--base-content--over--section); }";
    });
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);
    await reply(compile.mock.calls.length - 1);
    const frames = stubFrames();
    previewTheme(session, session.history.document.getState().theme);
    frames.run();
    const shown = vi.mocked(engine.setThemePreviewCss).mock.lastCall?.[0] ?? "";
    expect(shown).toContain(CANVAS_EVEN_SECTIONS);
  });

  it("keeps a chosen colour's preview until the CSS compiled with it is shown (5.30)", async () => {
    const { session, engine, compile, reply, edit } = setup();
    await reply(0);
    const theme = session.history.document.getState().theme;
    const chosen = { ...theme, colors: { ...theme.colors, primary: { l: 0.6, c: 0.2, h: 30 } } };
    stubFrames();
    previewTheme(session, chosen);
    endThemePreview(session, true);
    edit("Changed brand colour", (draft) => {
      draft.theme.colors.primary = { l: 0.6, c: 0.2, h: 30 };
    });
    expect(compile).toHaveBeenCalledTimes(2);
    // Until the change's CSS is shown, the preview stays: no flick back to the old colour.
    expect(engine.setThemePreviewCss).not.toHaveBeenLastCalledWith("");

    await reply(1);
    expect(engine.setSiteCss).toHaveBeenLastCalledWith(".css1{}", "bg-base-100");
    expect(engine.setThemePreviewCss).toHaveBeenLastCalledWith("");
  });

  it("keeps a second colour chosen while the first's CSS compiles, until its own is shown (5.30)", async () => {
    const { session, engine, compile, reply, edit } = setup();
    await reply(0);
    const theme = session.history.document.getState().theme;
    const choose = (h: number) => {
      const chosen = { ...theme, colors: { ...theme.colors, primary: { l: 0.6, c: 0.2, h } } };
      previewTheme(session, chosen);
      endThemePreview(session, true);
      edit("Changed brand colour", (draft) => {
        draft.theme.colors.primary = { l: 0.6, c: 0.2, h };
      });
    };
    stubFrames();
    choose(30);
    choose(90);
    expect(compile).toHaveBeenCalledTimes(3);

    // The first choice's CSS: the second colour's preview stays over it.
    await reply(1);
    expect(engine.setThemePreviewCss).not.toHaveBeenLastCalledWith("");
    await reply(2);
    expect(engine.setThemePreviewCss).toHaveBeenLastCalledWith("");
  });

  it("shows a side set in px at once, until the CSS compiled with it is shown (#1944)", async () => {
    const { session, engine, compile, reply, edit } = setup();
    await reply(0);
    expect(engine.setUncompiledCss).not.toHaveBeenCalled();

    session.history.run("Changed Section space inside", (draft) => {
      const section = draft.pages[draft.homePageId]?.doc.content[0];
      if (section !== undefined) section.props.padding = { top: 13 };
    });
    // In the change's own task: before the document is still, and so before any compile.
    expect(compile).toHaveBeenCalledTimes(1);
    const shown = vi.mocked(engine.setUncompiledCss).mock.lastCall?.[0] ?? "";
    expect(shown).toContain(String.raw`.pt-\[13px\]`);
    // The section's top with a Header joined to it too, which it may be.
    expect(shown).toContain(String.raw`.pt-\[calc\(var\(--wf-header-h\)\+13px\)\]`);
    expect(shown).not.toContain("pb-");

    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);
    expect(compile).toHaveBeenCalledTimes(2);
    expect(compile.mock.lastCall?.[0].candidates).toContain("pt-[13px]");
    // The rules stay until the CSS compiled with the px is shown, then go.
    expect(engine.setUncompiledCss).toHaveBeenCalledOnce();
    await reply(1);
    expect(engine.setUncompiledCss).toHaveBeenLastCalledWith("");

    // A size always compiled needs none.
    edit("Changed Section space inside", (draft) => {
      const section = draft.pages[draft.homePageId]?.doc.content[0];
      if (section !== undefined) section.props.padding = { top: "s" };
    });
    expect(engine.setUncompiledCss).toHaveBeenCalledTimes(2);
  });

  it("shows a half Hero's gap at once as its padding changes, and as it goes back (#1587)", async () => {
    const site = starterSite();
    const props = { ...siteLibrary.components.Hero?.defaults, id: "hero" };
    site.pages[site.homePageId]?.doc.content.push({
      type: "Hero",
      props: { ...props, variant: "split", imageFit: "half", image: { mediaId: "photo" } },
    });
    const { session, engine, compile, reply } = setup(undefined, { site });
    await reply(0);
    await reply(1);
    const pad = (padding: unknown) => {
      session.history.run("Changed Hero space inside", (draft) => {
        const hero = draft.pages[draft.homePageId]?.doc.content.at(-1);
        if (hero !== undefined) hero.props.padding = padding;
      });
      return vi.mocked(engine.setUncompiledCss).mock.lastCall?.[0] ?? "";
    };

    // The default gap is in the CSS compiled first; a wider one isn't, on any device.
    const compiles = compile.mock.calls.length;
    expect(pad({ left: 200 })).toContain(String.raw`.md\:pr-\[132px\]`);
    const tablet = pad({ $responsive: { desktop: {}, tablet: { left: 200 } } });
    expect(tablet).toContain(String.raw`.md\:pr-\[132px\]`);
    expect(tablet).toContain(String.raw`.lg\:pr-\[40px\]`);
    pad({ left: 200 });
    expect(compile).toHaveBeenCalledTimes(compiles);

    // Once the CSS is compiled with the wider gap, it has lost the default one.
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);
    expect(compile).toHaveBeenCalledTimes(compiles + 1);
    await reply(compiles);
    expect(engine.setUncompiledCss).toHaveBeenLastCalledWith("");
    expect(pad(undefined)).toContain(String.raw`.md\:pr-\[40px\]`);
    expect(compile).toHaveBeenCalledTimes(compiles + 1);
  });

  it("shows the px sides of the list of components drawn now, the nodes the same (#2158, C1)", () => {
    // The list `listFor` answers; another once the site's components are said to change.
    let library: ComponentLibrary = siteLibrary;
    const site = starterSite();
    const section = site.pages[site.homePageId]?.doc.content[0];
    if (section === undefined) throw new Error("no section");
    section.props.padding = { top: 13 };
    const session = createEditorSession(() => library, site);
    const engine = createFakeEngine();
    const compile = vi.fn(() => new Promise<CanvasCssResult>(() => {}));
    const stop = connectSiteCss(engine, session, compile, createSiteCssStatus(), NOTHING_DRAWN);
    session.history.run("Renamed site", (draft) => {
      draft.settings.general.name = "A name";
    });
    expect(vi.mocked(engine.setUncompiledCss).mock.lastCall?.[0]).toContain(
      String.raw`.pt-\[13px\]`,
    );

    // A Section with no space fields, drawn with a class of its own: no px side to show.
    const own = siteLibrary.components.Section;
    if (own === undefined) throw new Error("no Section");
    const { padding: _padding, ...fields } = own.fields;
    library = {
      components: {
        ...siteLibrary.components,
        Section: { ...own, fields, render: () => createElement("div", { className: "other" }) },
      },
    };
    // A change to the site that leaves every page's nodes the same objects.
    session.history.run("Renamed site", (draft) => {
      draft.settings.general.name = "Another name";
    });

    expect(engine.setUncompiledCss).toHaveBeenLastCalledWith("");
    stop();
  });

  it("compiles first the shared sections the page shown has copies of, and only those (#1956)", () => {
    const { compile } = setup(undefined, { site: siteWithShared(), collect: false });

    const first = compile.mock.calls[0]?.[0].candidates;
    expect(first).toEqual(expect.arrayContaining(["hours-box", "pt-[13px]"]));
    expect(first).not.toContain("map-box");
  });

  it("shows a px side set in a shared section at once, as on the page itself (#1944, #1956)", async () => {
    const { session, engine, reply } = setup(undefined, { site: siteWithShared() });
    await reply(0);
    await reply(1);
    // Its px is in the CSS compiled: nothing to lay over it.
    expect(engine.setUncompiledCss).not.toHaveBeenCalled();

    session.history.run("Changed Section space inside", (draft) => {
      const hours = draft.sharedSections[HOURS];
      if (hours !== undefined) hours.section.props.padding = { top: 17 };
    });

    const shown = vi.mocked(engine.setUncompiledCss).mock.lastCall?.[0] ?? "";
    expect(shown).toContain(String.raw`.pt-\[17px\]`);
  });

  it("shows another page's px sides at once when it's shown, before its CSS is compiled (#1944)", async () => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const other = "other" as PageId;
    site.pages[other] = { ...structuredClone(home), id: other, kind: "page", slug: "other" };
    site.pageOrder.push(other);
    const section = site.pages[other]?.doc.content[0];
    if (section === undefined) throw new Error("no section");
    section.props.margin = { $responsive: { desktop: {}, mobile: { bottom: 21 } } };
    const { session, engine, reply } = setup(undefined, { site, collect: false });
    await reply(0);
    expect(engine.setUncompiledCss).not.toHaveBeenCalled();

    session.showPage(other);

    const shown = vi.mocked(engine.setUncompiledCss).mock.lastCall?.[0] ?? "";
    expect(shown).toContain(String.raw`.max-md\:mb-\[21px\]`);
    expect(shown).toContain("margin-bottom: 21px;");
  });

  it("keeps the theme's variables custom.css reads, recompiling only when they change (6.8)", () => {
    const { compile, edit } = setup();

    edit("Edited site CSS", (draft) => {
      draft.code.css = ".heading { font-size: var(--text-xl); }";
    });
    expect(compile).toHaveBeenCalledTimes(2);
    expect(compile).toHaveBeenLastCalledWith(expect.objectContaining({ variables: ["--text-xl"] }));

    // Typing that reads nothing new of the theme compiles nothing.
    edit("Edited site CSS", (draft) => {
      draft.code.css = ".heading { font-size: var(--text-xl); color: red; }";
    });
    expect(compile).toHaveBeenCalledTimes(2);
  });

  it("collects no list again as a post is added, or its picture chosen or removed (#2955)", () => {
    const BLOG = "blog" as CollectionId;
    const POST = "spring-menu" as PageId;
    const site = testSite([{ type: "LatestPosts", props: { id: "latest", title: "News" } }]);
    site.collections[BLOG] = blogCollection(BLOG);
    const { session, compile, edit } = setup(undefined, { site });
    renderNodesToHtml.mockClear();

    edit("Added Post", (draft) => {
      insertPost(draft, BLOG, POST, "Our spring menu", {}, "2026-03-01");
    });
    // The new post's own page alone, in each of the contexts classes are collected in.
    const drawn = new Set(renderNodesToHtml.mock.calls.map(([nodes]) => nodes));
    expect([...drawn]).toEqual([session.history.document.getState().pages[POST]?.doc.content]);

    // Its own text may have asked for a compile; its picture asks for none.
    const compiles = compile.mock.calls.length;
    renderNodesToHtml.mockClear();
    const choose = (entry: PageEntry["entry"]) => (draft: SiteDoc) => {
      const post = draft.pages[POST];
      if (post !== undefined) post.entry = entry;
    };
    edit("Chose picture", choose({ date: "2026-03-01", picture: "photo" as MediaId }));
    edit("Removed picture", choose({ date: "2026-03-01" }));

    expect(renderNodesToHtml).not.toHaveBeenCalled();
    expect(compile).toHaveBeenCalledTimes(compiles);
  });

  it("waits for the document to be still before collecting classes", () => {
    const { session, compile } = setup();

    session.history.run("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS - 1);

    expect(compile).toHaveBeenCalledTimes(1);
  });

  it("shows an answer a newer request has overtaken until that one's comes", async () => {
    const { engine, edit, reply } = setup();
    edit("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });

    await reply(0);
    expect(engine.setSiteCss).toHaveBeenLastCalledWith(".css0{}", "bg-base-100");
    await reply(1);
    expect(engine.setSiteCss).toHaveBeenLastCalledWith(".css1{}", "bg-base-100");
  });

  it("drops an answer older than the styles shown", async () => {
    const { engine, edit, reply } = setup();
    edit("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });

    await reply(1);
    await reply(0);

    expect(engine.setSiteCss).toHaveBeenCalledOnce();
    expect(engine.setSiteCss).toHaveBeenCalledWith(".css1{}", "bg-base-100");
  });

  describe("on a site with a class only another page uses (#895)", () => {
    const ONLY_ELSEWHERE = "bg-[#123456]";
    const ON_THIRD_PAGE = "text-[#654321]";

    /** The starter site with two more pages, each using a class no other page does. */
    function siteWithOtherPages(): SiteDoc {
      const site = starterSite();
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      for (const [id, className] of [
        ["other", ONLY_ELSEWHERE],
        ["third", ON_THIRD_PAGE],
      ] as const) {
        const pageId = id as PageId;
        site.pages[pageId] = { ...structuredClone(home), id: pageId, kind: "page", slug: id };
        site.pageOrder.push(pageId);
        const heading = firstHeading(site, pageId);
        if (heading === undefined) throw new Error("no heading");
        heading.advanced = { className };
      }
      return site;
    }

    it("compiles the shown page first, then every page's classes", async () => {
      const { engine, compile, reply } = setup(undefined, {
        site: siteWithOtherPages(),
        collect: false,
      });

      expect(compile).toHaveBeenCalledOnce();
      expect(compile.mock.calls[0]?.[0].candidates).not.toContain(ONLY_ELSEWHERE);
      expect(compile.mock.calls[0]?.[0].candidates).toContain("navbar");

      // One list a tick, between the editor's other work: not the whole site at once, as when
      // a list never collected passed for collected (C1, #2159).
      vi.advanceTimersByTime(0);
      expect(compile).toHaveBeenCalledOnce();
      vi.runAllTimers();

      expect(compile).toHaveBeenCalledTimes(2);
      expect(compile.mock.calls[1]?.[0].candidates).toEqual(
        expect.arrayContaining([ONLY_ELSEWHERE, ON_THIRD_PAGE, "navbar", "pt-32"]),
      );
      // The first styles show at once, though the whole site's are asked for meanwhile.
      await reply(0);
      expect(engine.setSiteCss).toHaveBeenLastCalledWith(".css0{}", "bg-base-100");
      await reply(1);
      expect(engine.setSiteCss).toHaveBeenLastCalledWith(".css1{}", "bg-base-100");
    });

    it("compiles a page shown before every page is collected at once", () => {
      const { session, compile } = setup(undefined, {
        site: siteWithOtherPages(),
        collect: false,
      });

      session.showPage("other" as PageId);

      expect(compile).toHaveBeenCalledTimes(2);
      expect(compile.mock.calls[1]?.[0].candidates).toContain(ONLY_ELSEWHERE);
      expect(compile.mock.calls[1]?.[0].candidates).not.toContain(ON_THIRD_PAGE);
    });

    it("compiles nothing more for a page shown once every page is collected", () => {
      const { session, compile } = setup(undefined, { site: siteWithOtherPages() });
      expect(compile).toHaveBeenCalledTimes(2);

      session.showPage("other" as PageId);

      expect(compile).toHaveBeenCalledTimes(2);
    });

    it("collects no more once stopped", () => {
      const { compile, stop } = setup(undefined, { site: siteWithOtherPages(), collect: false });

      stop();
      vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);

      expect(compile).toHaveBeenCalledOnce();
    });
  });

  it("keeps the last styles when a compile fails, and tries again after the next change", async () => {
    const { engine, compile, reply, edit } = setup(() => failed(false));

    await reply(0);
    expect(engine.setSiteCss).not.toHaveBeenCalled();

    // Same classes, but the last compile failed.
    edit("Edited Heading text", (draft) => {
      const heading = firstHeading(draft);
      if (heading !== undefined) heading.text = "Again";
    });
    expect(compile).toHaveBeenCalledTimes(2);
  });

  it("keeps the styles shown while a later compile fails, as when its worker restarts (#1989)", async () => {
    const { engine, compile, reply, edit } = setup((n) =>
      n === 0 ? { status: "compiled", css: ".css0{}", bodyClass: "bg-base-100" } : failed(false),
    );
    await reply(0);

    edit("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });
    await reply(1);

    // Nothing replaces the last styles: the canvas never shows the page unstyled.
    expect(engine.setSiteCss).toHaveBeenCalledOnce();
    expect(engine.setSiteCss).toHaveBeenCalledWith(".css0{}", "bg-base-100");
    // The theme is asked for again with the next change, from the new worker.
    edit("Edited Heading text", (draft) => {
      const heading = firstHeading(draft);
      if (heading !== undefined) heading.text = "Again";
    });
    expect(compile).toHaveBeenCalledTimes(3);
  });

  it("handles a compile call that rejects, and tries again after the next change", async () => {
    const session = sessionWith();
    const compile = vi.fn(() => Promise.reject(new Error("IPC failed")));
    connectSiteCss(createFakeEngine(), session, compile, createSiteCssStatus(), NOTHING_DRAWN);
    await Promise.resolve();

    session.history.run("Changed site name", (draft) => {
      draft.settings.general.name = "Bakery";
    });
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);

    expect(compile).toHaveBeenCalledTimes(2);
    // No other try mends the call itself (#2595).
    await Promise.resolve();
    vi.advanceTimersByTime(60_000);
    expect(compile).toHaveBeenCalledTimes(2);
  });

  describe("a compile that may pass on another try (#2595)", () => {
    /** Each try fails, then the next is answered after its delay. */
    const failEach = async (
      { compile, reply }: Pick<ReturnType<typeof setup>, "compile" | "reply">,
      tries: number,
    ) => {
      for (let n = 0; n < tries; n++) {
        await reply(n);
        const delay = SITE_CSS_RETRY_DELAYS_MS[n];
        if (delay === undefined) return;
        vi.advanceTimersByTime(delay - 1);
        expect(compile).toHaveBeenCalledTimes(n + 1);
        vi.advanceTimersByTime(1);
        expect(compile).toHaveBeenCalledTimes(n + 2);
      }
    };

    it("is sent again by itself, with no change, and its styles shown", async () => {
      const { engine, compile, reply, status } = setup((n) =>
        n === 0 ? failed(true) : { status: "compiled", css: ".css1{}", bodyClass: "bg-base-100" },
      );

      await failEach({ compile, reply }, 1);
      await reply(1);

      expect(compile.mock.calls[1]?.[0]).toEqual(compile.mock.calls[0]?.[0]);
      expect(engine.setSiteCss).toHaveBeenCalledWith(".css1{}", "bg-base-100");
      expect(status.failed.getState()).toBe(false);
    });

    it("is tried five times in all, then says it has failed, with nothing shown", async () => {
      const { compile, reply, status } = setup(() => failed(true));

      await failEach({ compile, reply }, SITE_CSS_RETRY_DELAYS_MS.length);
      expect(status.failed.getState()).toBe(false);
      await reply(SITE_CSS_RETRY_DELAYS_MS.length);

      vi.advanceTimersByTime(60_000);
      expect(compile).toHaveBeenCalledTimes(SITE_CSS_RETRY_DELAYS_MS.length + 1);
      expect(status.failed.getState()).toBe(true);
    });

    it("keeps the last styles once some are shown, and says they're outdated after the last try (#3162)", async () => {
      const { compile, reply, edit, status } = setup((n) =>
        n === 0 ? { status: "compiled", css: ".css0{}", bodyClass: "" } : failed(true),
      );
      await reply(0);
      edit("Changed theme", (draft) => {
        draft.theme = { ...DEFAULT_THEME, preset: "dark" };
      });

      for (let n = 1; n <= SITE_CSS_RETRY_DELAYS_MS.length + 1; n++) {
        expect(status.outdated.getState()).toBe(false);
        await reply(n);
        vi.advanceTimersByTime(10_000);
      }

      expect(compile).toHaveBeenCalledTimes(SITE_CSS_RETRY_DELAYS_MS.length + 2);
      expect(status.failed.getState()).toBe(false);
      expect(status.outdated.getState()).toBe(true);
    });

    it("isn't sent again when a newer request is out, before or after it failed", async () => {
      // The third request fails for good: nothing older may send it again.
      const { compile, reply, edit } = setup((n) => failed(n !== 2));
      const changeTheme = (preset: string) =>
        edit("Changed theme", (draft) => {
          draft.theme = { ...DEFAULT_THEME, preset };
        });

      // Overtaken while out: its failure starts no try.
      changeTheme("dark");
      expect(compile).toHaveBeenCalledTimes(2);
      await reply(0);
      vi.advanceTimersByTime(SITE_CSS_RETRY_DELAYS_MS[0] ?? 0);
      expect(compile).toHaveBeenCalledTimes(2);

      // Overtaken while its try waits: the try does nothing.
      await reply(1);
      changeTheme("cupcake");
      expect(compile).toHaveBeenCalledTimes(3);
      expect(compile.mock.calls[2]?.[0].theme.preset).toBe("cupcake");
      await reply(2);
      vi.advanceTimersByTime(60_000);
      expect(compile).toHaveBeenCalledTimes(3);
    });

    it("is tried from the first again after a change", async () => {
      const { compile, reply, edit } = setup(() => failed(true));
      await failEach({ compile, reply }, 3);
      expect(compile).toHaveBeenCalledTimes(4);

      edit("Changed theme", (draft) => {
        draft.theme = { ...DEFAULT_THEME, preset: "dark" };
      });
      expect(compile).toHaveBeenCalledTimes(5);
      await reply(4);
      // The change's compile is the first try: the next waits the first delay, not the fourth.
      vi.advanceTimersByTime(SITE_CSS_RETRY_DELAYS_MS[0] ?? 0);
      expect(compile).toHaveBeenCalledTimes(6);
    });

    it("isn't tried again once stopped", async () => {
      const { compile, reply, stop } = setup(() => failed(true));
      await reply(0);
      stop();

      vi.advanceTimersByTime(60_000);
      expect(compile).toHaveBeenCalledOnce();
    });
  });

  it("does nothing with a failure answered after it's stopped (#2595)", async () => {
    // One that may pass on another try: no try for a canvas that has gone.
    const retried = setup(() => failed(true));
    retried.stop();
    await retried.reply(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(retried.compile).toHaveBeenCalledOnce();

    // One that would fail again: not said, as stopping reset it for the next canvas.
    const final = setup(() => failed(false));
    final.stop();
    await final.reply(0);
    expect(final.status.failed.getState()).toBe(false);
  });

  it("doesn't send again a compile that would fail the same way, and says so (#2595)", async () => {
    const { compile, reply, status } = setup(() => failed(false));
    await reply(0);

    vi.advanceTimersByTime(60_000);
    expect(compile).toHaveBeenCalledOnce();
    expect(status.failed.getState()).toBe(true);
  });

  it("sends it again at once on Try again, from the first try (#2595)", async () => {
    const { engine, compile, reply, status } = setup((n) =>
      n === 0 ? failed(false) : { status: "compiled", css: ".css1{}", bodyClass: "" },
    );
    await reply(0);
    expect(status.failed.getState()).toBe(true);

    status.retry();
    // The cover says it's opening again at once, not the failure (CanvasCover).
    expect(status.failed.getState()).toBe(false);
    expect(compile).toHaveBeenCalledTimes(2);
    await reply(1);

    expect(engine.setSiteCss).toHaveBeenCalledWith(".css1{}", "");
    expect(status.failed.getState()).toBe(false);
  });

  it("says the styles are outdated until newer ones show, and not for an older compile's (#3162)", async () => {
    const { compile, reply, edit, status, stop } = setup((n) =>
      n === 2 || n === 4 || n === 6
        ? failed(false)
        : { status: "compiled", css: `.css${n}{}`, bodyClass: "" },
    );
    await reply(0);
    const changeTheme = (preset: string) =>
      edit("Changed theme", (draft) => {
        draft.theme = { ...DEFAULT_THEME, preset };
      });

    changeTheme("dark");
    changeTheme("cupcake");
    await reply(2);
    expect(status.outdated.getState()).toBe(true);
    // The change before the one that failed, answered late.
    await reply(1);
    expect(status.outdated.getState()).toBe(true);

    status.retry();
    expect(status.outdated.getState()).toBe(false);
    await reply(3);
    expect(status.outdated.getState()).toBe(false);

    changeTheme("dark");
    await reply(4);
    expect(status.outdated.getState()).toBe(true);
    // The next change's styles come, with nobody asking again.
    changeTheme("cupcake");
    await reply(5);
    expect(status.outdated.getState()).toBe(false);

    changeTheme("dark");
    await reply(6);
    expect(status.outdated.getState()).toBe(true);
    stop();
    expect(status.outdated.getState()).toBe(false);
    expect(compile).toHaveBeenCalledTimes(7);
  });

  it("says they're outdated when the first to show are older than ones that failed (#3162)", async () => {
    const { engine, reply, edit, status } = setup((n) =>
      n === 1 ? failed(false) : { status: "compiled", css: `.css${n}{}`, bodyClass: "" },
    );
    edit("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });
    await reply(1);
    expect(status.failed.getState()).toBe(true);
    expect(status.outdated.getState()).toBe(false);

    await reply(0);
    expect(engine.setSiteCss).toHaveBeenCalledWith(".css0{}", "");
    expect(status.failed.getState()).toBe(false);
    expect(status.outdated.getState()).toBe(true);

    status.retry();
    await reply(2);
    expect(status.outdated.getState()).toBe(false);
  });

  it("doesn't say so while the latest is still to be tried again (#3162)", async () => {
    const { reply, edit, status } = setup((n) =>
      n === 1 ? failed(true) : { status: "compiled", css: `.css${n}{}`, bodyClass: "" },
    );
    edit("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });
    await reply(1);
    await reply(0);
    expect(status.outdated.getState()).toBe(false);
  });

  it("answers no Try again once stopped, and says no failure", async () => {
    const { compile, reply, status, stop } = setup(() => failed(false));
    await reply(0);
    stop();

    status.retry();
    expect(compile).toHaveBeenCalledOnce();
    expect(status.failed.getState()).toBe(false);
  });

  it("sends nothing after it's stopped, a change sent early by Try again included", async () => {
    const { session, compile, reply, status, stop } = setup(() => failed(false));
    await reply(0);
    session.history.run("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });
    // Sends the change with it, before its wait is over, and fails for good.
    status.retry();
    await reply(1);
    stop();
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);

    expect(compile).toHaveBeenCalledTimes(2);
  });

  it("stops listening and ignores late answers once stopped", async () => {
    const { session, engine, compile, stop, reply } = setup();
    session.history.run("Changed theme", (draft) => {
      draft.theme = { ...DEFAULT_THEME, preset: "dark" };
    });

    stop();
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);
    await reply(0);

    expect(compile).toHaveBeenCalledTimes(1);
    expect(engine.setSiteCss).not.toHaveBeenCalled();
  });

  it("styles the rest of a site with a component the library lacks (#142)", () => {
    const site = starterSite();
    site.layout.header = [{ type: "NoSuchComponent", props: { id: "c" } }];
    const session = sessionWith(site);
    const compile = vi.fn(
      async (_request: CanvasCssRequest): Promise<CanvasCssResult> => failed(false),
    );

    connectSiteCss(createFakeEngine(), session, compile, createSiteCssStatus(), NOTHING_DRAWN)();

    expect(compile).toHaveBeenCalledOnce();
    expect(compile.mock.calls[0]?.[0].candidates).toContain("site-section");
  });
});

describe("siteSelectors (6.8)", () => {
  it("has the pages', shared sections' and page template's classes and ids", () => {
    const HOURS = "shared-hours" as SharedSectionId;
    const site = structuredClone(starterSite());
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    site.sharedSections[HOURS] = {
      id: HOURS,
      name: "Hours",
      section: {
        type: "Section",
        props: { id: "s", advanced: { anchorId: "hours", className: "hours-box" }, content: [] },
      },
    };
    home.doc.content.push(
      { type: "SharedSectionCopy", props: { id: "c1", sharedSectionId: HOURS } },
      { type: "SharedSectionCopy", props: { id: "c2", sharedSectionId: HOURS, anchorSuffix: "2" } },
    );

    const used = siteSelectors(site, sessionWith(site));

    expect(used.classes).toContain("hours-box");
    expect(used.classes).toContain("site-section");
    expect(used.classes).toContain("min-h-screen");
    expect([...used.ids]).toEqual(expect.arrayContaining(["main", "hours", "hours-2"]));
  });

  it("has what a Latest posts, Social links and Post tags show, and no id made up for them (#2955)", () => {
    const site = testSite([
      {
        type: "Section",
        props: {
          id: "s",
          content: [
            { type: "SocialLinks", props: { id: "social" } },
            { type: "PostTags", props: { id: "tags" } },
          ],
        },
      },
      { type: "LatestPosts", props: { id: "latest" } },
    ]);
    const css =
      ".site-post-card {} .site-post-tags {} .site-social {} #below {} #blog {} #post-0 {} #logo {}";

    const unused = unusedCssRules(css, siteSelectors(site, sessionWith(site)));

    expect(unused.map((rule) => rule.selector)).toEqual(["#below", "#blog", "#post-0", "#logo"]);
  });
});

describe("a Footer's links to pages it chooses (#2955)", () => {
  const FOOTER: NodeDoc = { type: "Footer", props: { id: "footer", text: "", links: ["privacy"] } };
  const inColumn: NodeDoc = {
    type: "Footer",
    props: {
      id: "footer",
      text: "",
      columns: [
        {
          type: "FooterColumn",
          props: {
            id: "column",
            content: [
              { type: "MenuLinks", props: { id: "links", leaveOut: [], add: ["privacy"] } },
            ],
          },
        },
      ],
    },
  };
  const siteWith = (footer: NodeDoc) => testSite([], { layout: { header: [], footer: [footer] } });

  it("has the classes of its own small links, and of those its Menu links adds", () => {
    const site = siteWith(FOOTER);
    const css = ".site-footer-links {} .site-footer-column {}";

    expect(siteClasses(site, sessionWith(site))).toEqual(
      expect.arrayContaining(["site-footer-links", "gap-x-4", "link", "link-hover"]),
    );
    expect(
      unusedCssRules(css, siteSelectors(site, sessionWith(site))).map((rule) => rule.selector),
    ).toEqual([".site-footer-column"]);
    expect(siteClasses(siteWith(inColumn), sessionWith(siteWith(inColumn)))).toEqual(
      expect.arrayContaining(["link", "link-hover"]),
    );
  });
});

describe("a Footer's two forms on the canvas (#2983)", () => {
  const heading: NodeDoc = { type: "Heading", props: { id: "visit", text: "Visit us" } };
  const column: NodeDoc = { type: "FooterColumn", props: { id: "column", content: [heading] } };

  // The one it isn't in is there already as the first thing is dropped in, or the last taken out.
  it.each([
    ["nothing in its columns", []],
    ["a Heading in one", [column]],
  ])("has the classes of both, with %s", (_what, columns) => {
    const footer = (variant: string): NodeDoc => ({
      type: "Footer",
      props: { id: `footer-${variant}`, text: "© Rosa's Bakery", variant, columns },
    });
    const classesOf = (variant: string) => {
      const site = testSite([], { layout: { header: [], footer: [footer(variant)] } });
      return siteClasses(site, sessionWith(site));
    };
    const ruled = ["site-footer-columns", "site-footer-line", "border-t", "pt-6"];

    // To the sides, the other form has nothing of its own: its text and links, as the site has them.
    expect(classesOf("columns")).toEqual(expect.arrayContaining(ruled));
    expect(classesOf("centred")).toEqual(
      expect.arrayContaining([...ruled, "footer-center", "grid-flow-row", "grid-flow-col-dense"]),
    );
  });
});

describe("siteSelectors on a site with a Blog and no Latest posts of its own (#2955)", () => {
  const BLOG = "blog" as CollectionId;
  const css = ".site-post-card {} .site-latest-posts {} .justify-between {} .site-post-row {}";
  const unused = (site: SiteDoc) =>
    unusedCssRules(css, siteSelectors(site, sessionWith(site))).map((rule) => rule.selector);

  it("has what the Blog's own pages show, which only the export writes", () => {
    const site = testSite([{ type: "Heading", props: { id: "heading", text: "Hello" } }]);
    // Without a Blog, none of them is on any page.
    expect(unused(site)).toContain(".site-post-card");
    const withBlog = { ...site, collections: { [BLOG]: blogCollection(BLOG) } };

    // Its pages list posts as cards, with links to the newer and older ones.
    expect(unused(withBlog)).toEqual([".site-post-row"]);
  });
});

describe("the classes in what the site's own components drew (C4)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("are compiled at once with the site's, rendering no page again, and told once they are shown", async () => {
    const { compile, reply, drawn, edit, styledWith } = setup();
    // The canvas has none of them until its first styles.
    expect(styledWith.mock.calls).toEqual([[new Set()]]);
    await reply(0);
    const compiles = compile.mock.calls.length;
    renderNodesToHtml.mockClear();

    drawn.setState(["own-one", "own-two"], true);
    expect(compile).toHaveBeenCalledTimes(compiles + 1);
    // Sent apart from the site's, as the compile checks each of them first (#2163).
    expect(compile.mock.lastCall?.[0]).toMatchObject({
      candidates: expect.arrayContaining(["site-section"]),
      ownCandidates: ["own-one", "own-two"],
    });
    expect(renderNodesToHtml).not.toHaveBeenCalled();
    expect(styledWith.mock.lastCall?.[0].has("own-two")).toBe(false);
    await reply(compiles);
    expect(styledWith.mock.lastCall?.[0].has("own-two")).toBe(true);

    // And stay in what a later change compiles.
    edit("Changed the theme", (draft) => {
      draft.theme.preset = "other";
    });
    expect(compile.mock.lastCall?.[0].ownCandidates).toContain("own-two");
  });

  it("that come during a compile are compiled together once it ends, however it does", async () => {
    const { compile, reply, drawn, stop } = setup((n) =>
      n === 1 ? failed(false) : { status: "compiled", css: `.css${n}{}`, bodyClass: "" },
    );
    await reply(0);
    const compiles = compile.mock.calls.length;
    expect(compiles).toBe(1);
    for (const count of [1, 2, 3, 4]) {
      drawn.setState(["own-1", "own-2", "own-3", "own-4"].slice(0, count), true);
    }
    expect(compile).toHaveBeenCalledTimes(compiles + 1);
    await reply(compiles);
    expect(compile).toHaveBeenCalledTimes(compiles + 2);
    expect(compile.mock.lastCall?.[0].ownCandidates).toContain("own-4");
    await reply(compiles + 1);
    expect(compile).toHaveBeenCalledTimes(compiles + 2);

    // Nor for a canvas that went meanwhile.
    drawn.setState(["own-5"], true);
    drawn.setState(["own-6"], true);
    stop();
    await reply(compiles + 2);
    expect(compile).toHaveBeenCalledTimes(compiles + 3);
  });

  it("are left out when too long for a compile, which would refuse them all", () => {
    const { compile, drawn, edit } = setup();
    const long = (name: string) => `bg-[${name.repeat(80)}]`;
    drawn.setState(["own-one", long("own")], true);
    edit("Added a class", (draft) => {
      const node = draft.pages[draft.homePageId]?.doc.content[0];
      if (node !== undefined) node.props.advanced = { className: long("adv") };
    });
    const request = compile.mock.lastCall?.[0];
    expect(request?.ownCandidates).toEqual(["own-one"]);
    expect(canvasChannels.compileCss.request.safeParse([request]).success).toBe(true);
  });

  it("compile nothing once the canvas has gone", () => {
    const { compile, stop, drawn } = setup();
    const compiles = compile.mock.calls.length;
    stop();
    drawn.setState(["own-one"], true);
    vi.advanceTimersByTime(SITE_CSS_DEBOUNCE_MS);
    expect(compile).toHaveBeenCalledTimes(compiles);
  });
});
