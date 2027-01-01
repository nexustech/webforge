import { mediaIdSchema, type NodeDoc, type SiteCollection } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import {
  EDITOR_RENDER_CONTEXT,
  type FieldDef,
  PAGE_TEXT_KEY,
  type RenderContext,
  type ResolvedImage,
  renderNodesToHtml,
  siteLibrary,
} from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { canvasSettingsContext, shownPostContext } from "../site-settings/index.js";
import { sessionWith } from "../testing/fixtures.js";
import {
  classesOfHtml,
  contextWith,
  idsOfHtml,
  PARTS,
  siteClasses,
  siteSelectors,
} from "./site-css.js";

// The canvas's CSS has the classes of whatever an element can show there (#2955): every kind in the
// library, drawn as the canvas draws it with each part of its context filled in and left empty,
// alone on a site, so no other element brings a class it lacks. What the canvas gives here is
// written apart from what the classes are collected with (`PARTS`), its words and ids its own.

const PICTURE: ResolvedImage = {
  sources: [],
  src: "shop.png",
  fallback: { type: "image/png", srcset: "" },
  width: 1600,
  height: 1000,
  alt: "Our shop",
};

const POST: SiteCollection["items"][number]["values"] = {
  title: { kind: "text", text: "Our spring menu" },
  date: { kind: "date", date: "2026-03-01" },
  summary: { kind: "text", text: "What's new" },
  picture: { kind: "image", mediaId: mediaIdSchema.parse("shop") },
  tags: { kind: "tags", tags: [{ name: "News", path: "journal/tag/news" }] },
};

const JOURNAL: SiteCollection = {
  id: "journal",
  name: "Journal",
  folder: "journal",
  items: [{ pageId: "spring-menu", path: "journal/spring-menu", values: POST }],
};

/** The page a link goes to, which a field that takes pages chooses. */
const ABOUT = "about";

/** The canvas's context on a new site: its hints, and nothing filled in. */
function newSiteContext(): RenderContext {
  return {
    ...EDITOR_RENDER_CONTEXT,
    ...canvasSettingsContext(starterSite().settings),
    emptyImage: () => "Choose an image",
    // Whether a Footer's columns show anything (#2983), which the canvas always says: without it,
    // a Footer without columns is the site's own, which the canvas never draws.
    footerColumns: "none",
  };
}

/** The canvas's context by what the site has, each beside the rest filled in. */
function canvasContexts(): Readonly<Record<string, RenderContext>> {
  const empty = newSiteContext();
  const settings = structuredClone(starterSite().settings);
  settings.contact.phone = "+44 1632 960001";
  settings.contact.email = "hello@rosasbakery.example";
  settings.contact.openingHours = [{ days: ["tue", "wed"], opens: "07:00", closes: "15:00" }];
  settings.social.profiles = [{ network: "instagram", url: "https://example.com/rosa" }];
  settings.forms.service = { kind: "formspree", formId: "rosa1" };
  const page = { label: "About", href: "#", current: true, pageId: ABOUT };
  const full: RenderContext = {
    ...empty,
    ...canvasSettingsContext(settings),
    logo: "shop",
    logoOnDark: "shop",
    image: () => PICTURE,
    navigation: [page, { label: "More", current: true, children: [page] }],
    pageLinks: [page],
    posts: () => JOURNAL,
  };
  const joined = {
    section: "first",
    inverse: false,
    text: "",
    around: PAGE_TEXT_KEY,
    grounds: ["neutral"],
  } as const;
  const post = { values: POST, labels: { tags: "Tags" }, address: "https://example.com/spring" };
  return {
    empty,
    full,
    "without pictures": { ...full, image: () => null },
    "with a Blog without posts": { ...full, posts: () => ({ ...JOURNAL, items: [] }) },
    "with a joined Header": { ...full, joinedHeader: joined },
    "with a joined Header over a dark colour": {
      ...full,
      joinedHeader: joined,
      darkGrounds: { colors: ["neutral"], inverse: [] },
    },
    "with a joined Header's name, no logo": {
      ...empty,
      joinedHeader: { ...joined, inverse: true, grounds: [] },
    },
    "above a section that fills the window": { ...full, belowHeader: "first" },
    // Which changes what is under them.
    "with something in the Footer's columns": { ...full, footerColumns: "shown" },
    "on a post": { ...full, ...shownPostContext(post) },
    "on a post with nothing filled in": {
      ...full,
      ...shownPostContext({ values: {}, labels: {}, address: undefined }),
    },
  };
}

/** The choices `field` offers that decide which of its elements a kind draws. */
function choicesOf(field: FieldDef): readonly unknown[] {
  if (field.kind === "toggle") return [true, false];
  if (field.kind === "select") return field.options.map(({ value }) => value);
  if (field.kind === "pages") return [[ABOUT]];
  return [];
}

/** Choices a kind draws something more with only together, besides each alone. */
const TOGETHER: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  // Its two logos: one on its first section's dark colour, the other once the page has scrolled.
  Header: { background: "section", sticky: true },
};

/** How many kinds have a field of each name: one most have (Animation) is the frame's own. */
const KINDS_WITH = new Map<string, number>();
for (const { fields } of Object.values(siteLibrary.components)) {
  for (const name of Object.keys(fields)) KINDS_WITH.set(name, (KINDS_WITH.get(name) ?? 0) + 1);
}

/** The kind `type` as added, then in each of its layouts and with each choice of its own fields. */
function drawnAs(type: string): NodeDoc[] {
  const def = siteLibrary.components[type];
  if (def === undefined) throw new Error(`No ${type}`);
  const node = (id: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
    type,
    props: { ...structuredClone(def.defaults), ...props, id },
  });
  return [
    node("as-added"),
    ...(TOGETHER[type] === undefined ? [] : [node("together", TOGETHER[type])]),
    ...Object.entries(def.fields)
      // Its layouts too, a field most sections have, each with its own.
      .filter(([name]) => name === "variant" || (KINDS_WITH.get(name) ?? 0) <= 10)
      .flatMap(([name, field]) =>
        choicesOf(field)
          // As added already.
          .filter((value) => value !== def.defaults[name])
          .map((value) => node(`${name}-${String(value)}`, { [name]: value })),
      ),
  ];
}

/** The kinds whose layouts and choices are drawn in every state, not only filled in and empty. */
const SHARED: ReadonlySet<string> = new Set(["Header", "Footer"]);

describe("every kind in the library, alone on a site (#2955)", () => {
  const contexts = canvasContexts();

  it("is drawn in its layouts and with its own choices too", () => {
    const ids = drawnAs("LatestPosts").map((node) => node.props.id);

    expect(ids).toEqual(
      expect.arrayContaining(["as-added", "variant-list", "showPicture-false", "allPosts-false"]),
    );
  });

  it.each(Object.keys(siteLibrary.components))("%s has its classes, and no other id", (type) => {
    const nodes = drawnAs(type);
    const inLayout = siteLibrary.components[type]?.place === "layout";
    const site = inLayout
      ? testSite([], { layout: { header: nodes, footer: [] } })
      : testSite(nodes);
    const session = sessionWith(site);
    const collected = new Set(siteClasses(site, session));
    const ids = new Set(["main"]);
    const missing: string[] = [];
    for (const [index, node] of nodes.entries()) {
      for (const [when, context] of Object.entries(contexts)) {
        // As added, in every state; each choice, with everything filled in and with nothing, but
        // for the Header's and the Footer's, whose look changes with what is around it or in it:
        // those in every state too.
        if (index > 0 && !SHARED.has(type) && when !== "empty" && when !== "full") continue;
        const html = renderNodesToHtml([node], siteLibrary, context, { includeHidden: true });
        for (const id of idsOfHtml(html)) ids.add(id);
        for (const name of new Set(classesOfHtml(html))) {
          if (!collected.has(name)) missing.push(`${node.props.id}, ${when}: ${name}`);
        }
      }
    }

    expect(missing).toEqual([]);
    // An id only what the classes are collected with has would hide a CSS rule that matches nothing.
    expect([...siteSelectors(site, session).ids].filter((id) => !ids.has(id))).toEqual([]);
  });
});

describe("what the classes are collected with (#2955)", () => {
  const filled = contextWith("filled");
  const parts = (Object.keys(PARTS) as (keyof typeof PARTS)[]).filter(
    (part) => PARTS[part].filled !== undefined,
  );
  const classesOf = (type: string, context: RenderContext) =>
    classesOfHtml(renderNodesToHtml(drawnAs(type), siteLibrary, context, { includeHidden: true }));

  // One that draws nothing, a link its element passes over say, leaves that element's classes out.
  it.each(parts)("has a class of some kind only with %s filled in", (part) => {
    const context = { ...filled, [part]: EDITOR_RENDER_CONTEXT[part] };
    const needsIt = Object.keys(siteLibrary.components).find((type) => {
      const without = new Set(classesOf(type, context));
      return classesOf(type, filled).some((name) => !without.has(name));
    });

    expect(needsIt).toBeDefined();
  });
});
