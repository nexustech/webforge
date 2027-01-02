// @vitest-environment happy-dom
import { t } from "@webforge/i18n";
import {
  copiedNodeId,
  eachNode,
  findNode,
  type NodeDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { testImage, testNode } from "@webforge/model/testing";
import {
  EDITOR_RENDER_CONTEXT,
  type ResolvedImage,
  renderNodesToHtml,
  siteLibrary,
} from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import type { ItemCssApi } from "../editor/item-css.js";
import { sessionWith } from "../testing/fixtures.js";
import {
  editStylesheet,
  moveLookToCss,
  stylesheetOf,
  targetSelected,
} from "./stylesheet-actions.js";

const heading = (id: string, props: Record<string, unknown> = {}): NodeDoc => ({
  type: "Heading",
  props: { id, text: "Opening times", ...props },
});

/**
 * A session on a site whose home page has `nodes`, with `css` as its stylesheet, its theme's `looks`
 * and the pictures in `media`.
 */
function setUp(
  nodes: NodeDoc[],
  css = "",
  {
    looks,
    media = {},
    change,
  }: {
    looks?: SiteDoc["theme"]["looks"];
    media?: SiteDoc["media"];
    /** What else the site has. */
    change?: (site: SiteDoc) => void;
  } = {},
) {
  const site: SiteDoc = { ...structuredClone(starterSite()), media };
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("No home page");
  home.doc.content = nodes;
  site.code.css = css;
  if (looks !== undefined) site.theme = { ...site.theme, looks };
  change?.(site);
  const session = sessionWith(site);
  const labels = () => session.history.entries().map((entry) => entry.label);
  const node = (id: string) =>
    session.history.document
      .getState()
      .pages[site.homePageId]?.doc.content.find((each) => each.props.id === id);
  return { session, labels, node, css: () => stylesheetOf(session.history.document.getState()) };
}

/**
 * The styles worker: the item with `rootClass` on its element, and a rule for each class the
 * site's styles have, which are `known`: a Tailwind utility, a daisyUI component, a look's class.
 */
const worker = (rootClass: string, known: readonly string[]): ItemCssApi => ({
  itemHtml: vi.fn(async () => ({
    status: "html" as const,
    html: `<!-- item --><h2 class="${rootClass}"><span>Opening times</span></h2>`,
  })),
  classCss: vi.fn(async (_theme, classes: readonly string[]) => ({
    status: "css" as const,
    css: classes.map((name) =>
      known.includes(name) ? `.${CSS.escape(name)} {\n  --set: 1;\n}` : null,
    ),
  })),
});

afterEach(() => {
  vi.useRealTimers();
});

describe("editStylesheet (CT-8, 6.8)", () => {
  it("makes each stretch of typing one undo step, which a pause ends", () => {
    vi.useFakeTimers();
    const { session, labels, css } = setUp([]);

    editStylesheet(session, ".a");
    vi.advanceTimersByTime(200);
    editStylesheet(session, ".a {");
    vi.advanceTimersByTime(200);
    editStylesheet(session, ".a {}");
    expect(labels()).toEqual(["Edited site CSS"]);

    vi.advanceTimersByTime(5000);
    editStylesheet(session, ".a {}\n.b {}");
    expect(labels()).toEqual(["Edited site CSS", "Edited site CSS"]);
    expect(css()).toBe(".a {}\n.b {}");

    session.history.undo();
    expect(css()).toBe(".a {}");
    session.history.undo();
    expect(css()).toBe("");
  });

  it("says the owner wrote what they type, so the code trust step never asks about it (#975)", () => {
    const { session } = setUp([], ".a {}");
    const written = vi.fn();
    session.onCodeWritten(written);

    editStylesheet(session, '.a { background: url("media/a.jpg"); }');
    editStylesheet(session, '.a { background: url("media/a.jpg"); }');

    expect(written.mock.calls).toEqual([[".a {}", '.a { background: url("media/a.jpg"); }']]);
  });

  it("makes no step when nothing changed", () => {
    const { session, labels } = setUp([], ".a {}");

    editStylesheet(session, ".a {}");
    expect(labels()).toEqual([]);
  });
});

describe("targetSelected (CT-8)", () => {
  it("adds a rule for the element's anchor, the caret inside it", async () => {
    const { session, labels, css } = setUp(
      [heading("hours", { advanced: { anchorId: "hours" } })],
      ".a {}",
    );
    session.select("hours");
    const written = vi.fn();
    session.onCodeWritten(written);

    const done = await targetSelected(session, worker("", []));

    expect(css()).toBe(".a {}\n\n#hours {\n  \n}\n");
    // The owner's, as what they type is (#975).
    expect(written).toHaveBeenCalledWith(".a {}", css());
    expect(done).toEqual({ caret: ".a {}\n\n#hours {\n  ".length });
    expect(labels()).toEqual(["Targeted Heading in the stylesheet"]);
  });

  it("gives an element without an anchor a class of its own, in the same step", async () => {
    const { session, labels, css, node } = setUp([
      heading("hours", { advanced: { className: "big" } }),
    ]);
    session.select("hours");

    await targetSelected(session, worker("", []));

    expect(node("hours")?.props.advanced).toEqual({ className: "big heading" });
    expect(css()).toBe(".heading {\n  \n}\n");
    expect(labels()).toHaveLength(1);
    session.history.undo();
    expect(node("hours")?.props.advanced).toEqual({ className: "big" });
    expect(css()).toBe("");
  });

  it("never writes a class the site's styles have, or one the site or stylesheet uses", async () => {
    // `heading` and `heading-2` make rules (as `hero` or `shadow-lg` would), `heading-3` is used on
    // the site, and the stylesheet names `heading-4`.
    const { session, css, node } = setUp(
      [heading("hours"), heading("other", { advanced: { className: "heading-3" } })],
      ".heading-4 { color: red; }",
    );
    session.select("hours");
    const styles = worker("", ["heading", "heading-2"]);

    await targetSelected(session, styles);

    expect(node("hours")?.props.advanced).toEqual({ className: "heading-5" });
    expect(css()).toContain(".heading-5 {");
    expect(styles.classCss).not.toHaveBeenCalledWith(expect.anything(), ["heading-3"]);
  });

  it("makes no class when the styles can't be asked, nor when nothing is selected", async () => {
    const { session, labels } = setUp([heading("hours")]);
    const failing: ItemCssApi = {
      ...worker("", []),
      classCss: vi.fn(async () => ({ status: "failed" as const })),
    };

    expect(await targetSelected(session, failing)).toEqual({
      refused: "Nothing selected: select an element on the canvas first.",
    });
    session.select("hours");
    expect(await targetSelected(session, failing)).toEqual({
      refused: "A class for this element couldn't be made. Try again.",
    });
    expect(labels()).toEqual([]);
  });
});

describe("moveLookToCss (CT-8)", () => {
  const LOOK = ["text-3xl", "rounded-box!", "opacity-50!"];
  const api = (rootClass: string) => worker(rootClass, LOOK);

  it("turns the element's own look into a rule under a class of its own, in one step", async () => {
    const { session, labels, css, node } = setUp(
      [heading("hours", { lookOpacity: "50", lookCorners: "large" })],
      ".a {}",
    );
    session.select("hours");
    const written = vi.fn();
    session.onCodeWritten(written);

    const done = await moveLookToCss(session, api("text-3xl rounded-box! opacity-50!"));

    expect(done).toEqual({ caret: ".a {}\n\n".length, moved: 2, kept: 0, keptColours: false });
    expect(written).toHaveBeenCalledWith(".a {}", css());
    expect(css()).toBe(".a {}\n\n.heading {\n  --set: 1;\n}\n.heading {\n  --set: 1;\n}\n");
    expect(node("hours")?.props.lookOpacity).toBeUndefined();
    expect(node("hours")?.props.lookCorners).toBeUndefined();
    expect(node("hours")?.props.advanced).toEqual({ className: "heading" });
    expect(labels()).toEqual(["Moved Heading's look to CSS"]);
    session.history.undo();
    expect(node("hours")?.props.lookOpacity).toBe("50");
    expect(css()).toBe(".a {}");
  });

  it("leaves a setting that styles a part inside the element", async () => {
    const { session, node } = setUp([
      heading("hours", { lookOpacity: "50", lookCorners: "large" }),
    ]);
    session.select("hours");

    const done = await moveLookToCss(session, api("opacity-50!"));

    expect(done).toMatchObject({ moved: 1, kept: 1 });
    expect(node("hours")?.props.lookCorners).toBe("large");
    expect(node("hours")?.props.lookOpacity).toBeUndefined();
  });

  it("moves a Background with the text colour that goes with it, as one setting (#2974)", async () => {
    const TEXT = "text-primary-content! wf-links-as-text";
    const move = async (rootClass: string) => {
      const { session, node, css } = setUp([heading("hours", { lookBackground: "primary" })]);
      session.select("hours");
      const known = `bg-primary! ${TEXT}`.split(" ");
      const done = await moveLookToCss(session, worker(rootClass, known));
      return { done, css: css(), left: node("hours")?.props.lookBackground };
    };
    const all = await move(`bg-primary! ${TEXT}`);
    expect(all).toMatchObject({ done: { moved: 1, kept: 0, keptColours: false }, left: undefined });
    expect(all.css.match(/--set/g)).toHaveLength(3);

    // Its place left the text's colour out: a Text colour was chosen round it.
    const without = await move("bg-primary! wf-links-as-text");
    expect(without).toMatchObject({
      done: { moved: 1, kept: 0, keptColours: false },
      left: undefined,
    });
    expect(without.css.match(/--set/g)).toHaveLength(2);
  });

  describe("with colours that something else goes by (#2974)", () => {
    const BRAND = { lookBackground: "primary" };
    const PICTURE: ResolvedImage = {
      sources: [],
      src: "shop.jpg",
      fallback: { type: "image/jpeg", srcset: "shop.jpg 640w" },
      width: 640,
      height: 427,
      alt: "Our shop",
    };
    /** The worker, drawing the site's items for real, each where it is. */
    const drawing: ItemCssApi = {
      itemHtml: async ({ snapshot, nodeId }) => {
        const regions = [...snapshot.layout.header, ...(snapshot.pages[0]?.doc.content ?? [])];
        const place = [...eachNode(regions)].find(({ node }) => node.props.id === nodeId);
        if (place === undefined) return { status: "html", html: null };
        const [heldBy] = place.ancestors;
        const html = renderNodesToHtml(
          [place.node],
          siteLibrary,
          { ...EDITOR_RENDER_CONTEXT, looks: snapshot.theme.looks ?? {}, image: () => PICTURE },
          heldBy === undefined ? {} : { heldBy },
        );
        return { status: "html", html };
      },
      classCss: async (_theme, classes) => ({
        status: "css",
        css: classes.map((name) =>
          /!$|^wf-|^(md:)?rounded-/.test(name)
            ? `.${CSS.escape(name)} { --was: "${name}"; }`
            : null,
        ),
      }),
    };
    const section = (id: string, props: object, ...content: NodeDoc[]): NodeDoc => ({
      type: "Section",
      props: { ...siteLibrary.components.Section?.defaults, id, ...props, content },
    });
    const accordion = (props: object = {}): NodeDoc => ({
      type: "Accordion",
      props: {
        id: "questions",
        items: [{ type: "AccordionItem", props: { id: "q", title: "When?", text: "<p>Now.</p>" } }],
        ...props,
      },
    });
    /** Moves the look of `id`: what it did, the classes in the rule, and the item's settings left. */
    const move = (id: string, ...nodes: NodeDoc[]) => moveWith(undefined, id, ...nodes);
    /** The same, in a theme with `looks`. */
    const moveWith = async (looks: SiteDoc["theme"]["looks"], id: string, ...nodes: NodeDoc[]) => {
      const { session, css } = setUp(nodes, "", { looks });
      session.select(id);
      const done = await moveLookToCss(session, drawing);
      const site = session.history.document.getState();
      const content = site.pages[site.homePageId]?.doc.content ?? [];
      const node = findNode(content, (each) => each.props.id === id);
      return {
        done,
        rule: [...css().matchAll(/--was: "([^"]+)"/g)].map((match) => match[1]),
        left: Object.keys(node?.props ?? {}).filter(
          (name) => name.startsWith("look") && node?.props[name] !== undefined,
        ),
      };
    };
    const STAYS = { refused: t("stylesheet.move.keptColours") };

    it("moves an element's Background where nothing goes by it", async () => {
      const { done, rule, left } = await move("a", section("s", {}, heading("a", BRAND)));
      expect(done).toMatchObject({ moved: 1, kept: 0, keptColours: false });
      expect(rule).toEqual(["bg-primary!", "text-primary-content!", "wf-links-as-text"]);
      expect(left).toEqual([]);
    });

    it("moves the corners an Image's shadow has from its picture or its frame (#1571)", async () => {
      const image = (props: object): NodeDoc => ({
        type: "Image",
        props: { id: "i", image: { mediaId: "shop" }, lookShadow: "large", ...props },
      });
      const rule = async (props: object) => (await move("i", image(props))).rule;
      expect(await rule({ rounded: true })).toEqual(["shadow-lg!", "rounded-box"]);
      expect(await rule({ rounded: true, ...BRAND, lookBorder: "thin" })).toContain("rounded-box");
      expect(await rule({ frame: "browser" })).toEqual(["shadow-lg!", "rounded-box"]);
      expect(await rule({ frame: "phone" })).toEqual(["shadow-lg!", "rounded-[2.5rem]"]);
      const lookShadow = { $responsive: { desktop: "large", mobile: "none" } };
      expect(await rule({ rounded: true, lookShadow })).toContain("md:rounded-box");
      // Without them it has none to move, and with a hover's shadow it keeps its own.
      expect(await rule({})).toEqual(["shadow-lg!"]);
      expect(await rule({ rounded: true, hover: "shadow" })).toEqual(["shadow-lg!"]);
    });

    it("leaves a List's colours and Align that its tags go by (#1574)", async () => {
      const tags = (props: object): NodeDoc => ({
        type: "List",
        props: {
          id: "l",
          style: "tags",
          items: [{ type: "ListItem", props: { id: "t", text: "Vegan" } }],
          ...props,
        },
      });
      expect((await move("l", tags(BRAND))).done).toEqual(STAYS);
      expect((await move("l", tags({ lookColor: "accent" }))).done).toEqual(STAYS);
      // And its Align, by which they wrap; the rest of its look moves.
      const { done, rule, left } = await move(
        "l",
        tags({ lookAlign: "right", lookShadow: "large" }),
      );
      expect(done).toMatchObject({ moved: 1, kept: 1 });
      expect(rule).toEqual(["shadow-lg!"]);
      expect(left).toEqual(["lookAlign"]);
      // A List with markers has nothing that goes by it.
      const plain = await move("l", tags({ style: "bullets", lookAlign: "right" }));
      expect(plain.rule).toEqual(["text-right!"]);
    });

    it("moves the whole look of a section whose cards take turns, which keep theirs (#1570)", async () => {
      const cards = {
        type: "Features",
        props: {
          ...siteLibrary.components.Features?.defaults,
          id: "f",
          variant: "cards",
          cardColors: "turns",
          ...BRAND,
          lookShadow: "large",
        },
      };
      const { rule, left } = await move("f", cards);
      expect({ rule, left }).toEqual({
        rule: ["bg-primary!", "text-primary-content!", "wf-links-as-text", "shadow-lg!"],
        left: [],
      });
    });

    it("leaves an Icon's Background, so its colour stays the one that goes with it (#3009)", async () => {
      const icon = {
        type: "Icon",
        props: { ...siteLibrary.components.Icon?.defaults, id: "i", ...BRAND },
      };
      // It's on the drawing in its element, which no rule for the element can style (2.22b).
      expect(await move("i", section("s", {}, icon))).toEqual({
        done: { refused: t("stylesheet.move.inside") },
        rule: [],
        left: ["lookBackground"],
      });
      // Nor does its section's move, which an Icon on it goes by.
      const plain = { type: "Icon", props: { ...siteLibrary.components.Icon?.defaults, id: "i" } };
      expect((await move("s", section("s", BRAND, plain))).done).toEqual(STAYS);
    });

    it("leaves a Hero's Text colour over its overlay, which its words take from it (#3076)", async () => {
      const hero = (props: object): NodeDoc => ({
        type: "Hero",
        props: { ...siteLibrary.components.Hero?.defaults, id: "h", lookColor: "accent", ...props },
      });
      // A rule on the section alone would leave its words in the overlay's colour.
      expect((await move("h", hero({ variant: "background" }))).done).toEqual(STAYS);
      // Beside its picture, they take whatever the section has.
      const { rule } = await move("h", hero({ variant: "split" }));
      expect(rule).toEqual(["text-accent!"]);
    });

    it("leaves a Button's border with it, so no edge shows in its place (#3015)", async () => {
      const button = {
        type: "Button",
        props: {
          ...siteLibrary.components.Button?.defaults,
          id: "b",
          label: "Book",
          link: { kind: "url", href: "https://example.com/" },
          lookBorder: "thick",
        },
      };
      // It's on the link in its element, which no rule for the element can style (2.22b).
      expect(await move("b", section("s", BRAND, button))).toEqual({
        done: { refused: t("stylesheet.move.inside") },
        rule: [],
        left: ["lookBorder"],
      });
    });

    it("leaves out the text's colour where one was chosen round it", async () => {
      const chosen = section("s", { lookColor: "accent" }, heading("a", BRAND));
      expect((await move("a", chosen)).rule).toEqual(["bg-primary!", "wf-links-as-text"]);
    });

    it("moves the text colour that goes with a surface or a shade inside another Background", async () => {
      const pale = section("s", BRAND, heading("a", { lookBackground: "base-200" }));
      expect((await move("a", pale)).rule).toEqual(["bg-base-200!", "text-base-content!"]);
      const shade = section("s", BRAND, heading("a", { lookBackground: "primary-100" }));
      expect((await move("a", shade)).rule).toEqual([
        "bg-primary-100!",
        "text-(--wf-on-primary-100)!",
        "wf-links-as-text",
      ]);
    });

    it("moves the colour a text has on a see-through one where it is, and no other (#3017)", async () => {
      const SHADE = { lookBackground: "accent-800/80" };
      const ruleIn = async (props: object, look: Record<string, unknown> = SHADE) =>
        (await move("a", section("s", props, heading("a", look)))).rule.filter((name) =>
          name?.includes("text-"),
        );
      // Another colour than it would have had: for what's behind it there, the page or the section's.
      expect(await ruleIn({})).toEqual([
        "text-(--wf-on-accent-800-o80--from--base-content--over--section)!",
      ]);
      expect(await ruleIn({ lookBackground: "[#ffffff]" })).toEqual([
        "text-(--wf-on-accent-800-o80--from--base-content--over--ffffff)!",
      ]);
      // The section's own, where that reads: a Reversed one's light text.
      expect(await ruleIn({ colors: "inverse", lookBackground: "[#ffffff]" })).toEqual([
        "text-base-content!",
      ]);
      // The one it would have had: the pair as it is, or that of the text around it.
      expect(await ruleIn({}, { lookBackground: "primary/90" })).toEqual(["text-primary-content!"]);
      expect(await ruleIn({}, { lookBackground: "primary/10" })).toEqual(["text-inherit!"]);
      // In each state, where what's round it is hovered beside it.
      expect(
        await ruleIn({ lookHoverColor: "[#111111]" }, { lookBackground: "[#eeeeee]/20" }),
      ).toEqual(["text-inherit!", "wf-round-hovered:text-inherit!"]);
      // And where the section alone is hovered, and not the box in it (#3078).
      const inside = heading("a", { lookBackground: "[#eeeeee]/60" });
      const box: NodeDoc = {
        type: "Columns",
        props: {
          ...siteLibrary.components.Columns?.defaults,
          id: "box",
          lookHoverColor: "accent",
          columns: [{ type: "Column", props: { id: "column", content: [inside] } }],
        },
      };
      const { rule } = await move("a", section("s", { lookHoverColor: "[#111111]" }, box));
      expect(rule.filter((name) => name?.includes("text-"))).toEqual([
        "text-inherit!",
        "wf-partly-hovered-1:text-(--wf-on-eeeeee-o60--over--111111)!",
        "wf-round-hovered:text-(--wf-on-eeeeee-o60--from--accent-content--over--accent)!",
      ]);
    });

    it("keeps the text of the Background under a faint gradient, not the one round it (#3017)", async () => {
      const faint = {
        lookGradientDirection: "toRight",
        lookGradientFrom: "accent/20",
        lookGradientTo: "primary/50",
      };
      const textIn = async (id: string, ...nodes: NodeDoc[]) =>
        (await move(id, ...nodes)).rule.filter((name) => /(^|:)text-/.test(name ?? ""));
      const onElement = (lookBackground: string) =>
        textIn("a", section("s", {}, heading("a", { ...faint, lookBackground })));
      expect(await onElement("primary")).toEqual(["text-primary-content!"]);
      // A shade's has no role to say, so it's the name, which the stylesheet has too.
      const name = "text-(--wf-on-accent-o20--primary-o50--over--primary-300)!";
      expect(await onElement("primary-300")).toEqual([name]);
      for (const shade of ["primary-100", "primary-800", "accent-100", "secondary-900"]) {
        expect(await onElement(shade)).toEqual([name.replace("primary-300", shade)]);
      }
      expect(
        await textIn(
          "s",
          section("s", { ...faint, lookBackground: "primary-300" }, heading("a", {})),
        ),
      ).toEqual([name]);
    });

    it("goes back to the text round it, when hovered or over a layout's own colour (#3017)", async () => {
      const hovered = { lookBackground: "primary", lookHoverColor: "primary/10" };
      const inPage = await move("a", section("s", {}, heading("a", hovered)));
      expect(inPage.rule.filter((name) => name?.includes("text-"))).toEqual([
        "text-primary-content!",
        "hover:text-inherit!",
      ]);
      const banner: NodeDoc = {
        type: "CallToAction",
        props: {
          ...siteLibrary.components.CallToAction?.defaults,
          id: "c",
          variant: "banner",
          lookBackground: "primary/10",
        },
      };
      const onBanner = await move("c", banner);
      expect(onBanner.done).toMatchObject({ moved: 1 });
      // Hovered too, it goes by the page, which its colour covers the band to show.
      const { lookBackground: _none, ...own } = banner.props;
      const hoveredBanner = await move("c", {
        ...banner,
        props: { ...own, lookHoverColor: "primary/10" },
      });
      expect(hoveredBanner.rule.filter((name) => name?.includes("text-"))).toEqual([
        "hover:text-base-content!",
      ]);
      expect(onBanner.rule.filter((name) => name?.includes("text-"))).toEqual([
        "text-base-content!",
      ]);
    });

    it("moves the text's colour too where the kind's look has the same Background (#3017)", async () => {
      // Without its own, the item is drawn as it was, so no class of its element's says it goes.
      const SHADE = { lookBackground: "accent-800/80" };
      const { done, rule } = await moveWith(
        { Heading: SHADE },
        "a",
        section("s", { lookBackground: "[#ffffff]" }, heading("a", SHADE)),
      );
      expect(done).toMatchObject({ moved: 1, keptColours: false });
      expect(rule).toContain("text-(--wf-on-accent-800-o80--from--base-content--over--ffffff)!");
    });

    it("moves the name of a colour that differs between a shared section's places (#3017)", async () => {
      const HOURS = "hours" as SharedSectionId;
      const copy = (id: string): NodeDoc => ({
        type: SHARED_COPY_TYPE,
        props: { id, sharedSectionId: HOURS },
      });
      const ruleIn = async (...nodes: NodeDoc[]) => {
        const { session, css } = setUp(nodes, "", {
          change: ({ theme, sharedSections }) => {
            // Dark stripes, where the page's dark text can't be read through a faint Background.
            theme.sections = { rhythm: "alternating" };
            theme.colors["base-200"] = theme.colors["base-content"];
            const held = section("s", {}, heading("a", { lookBackground: "primary/10" }));
            sharedSections[HOURS] = { id: HOURS, name: "Hours", section: held };
          },
        });
        session.select(copiedNodeId("one", "a"));
        expect(await moveLookToCss(session, drawing)).toMatchObject({ moved: 1 });
        return [...css().matchAll(/--was: "(text-[^"]+)"/g)].map((match) => match[1]);
      };
      const name = "text-(--wf-on-primary-o10--from--base-content--over--section)!";
      expect(await ruleIn(copy("one"))).toEqual(["text-inherit!"]);
      expect(await ruleIn(copy("one"), copy("two"))).toEqual([name]);
    });

    it("leaves a Background that a box, or an element's own surface, goes by", async () => {
      expect((await move("questions", accordion(BRAND))).done).toEqual(STAYS);
      // What's on a Background of its own goes by that one alone.
      const shade = heading("a", { lookBackground: "primary-100" });
      expect((await move("s", section("s", BRAND, shade))).done).toMatchObject({ moved: 1 });
    });

    it("leaves a Background that a fainter line goes by", async () => {
      const stats: NodeDoc = {
        type: "Stats",
        props: { ...siteLibrary.components.Stats?.defaults, id: "stats", ...BRAND },
      };
      expect((await move("stats", stats)).done).toEqual(STAYS);
    });

    it("leaves the colour when hovered with the Background it goes with, and moves the rest", async () => {
      const both = { ...BRAND, lookHoverColor: "base-200", lookOpacity: "50" };
      const { done, rule, left } = await move("questions", accordion(both));
      expect(done).toMatchObject({ moved: 1, kept: 0, keptColours: true });
      expect(rule).toEqual(["opacity-50!"]);
      expect(left).toEqual(["lookBackground", "lookHoverColor"]);
    });

    it("leaves a Text colour that an element's own surface goes by, not one it's only inherited by", async () => {
      const pale = heading("a", { lookBackground: "base-200" });
      const chosen = section("s", { lookColor: "accent" }, pale);
      expect((await move("s", chosen)).done).toEqual(STAYS);
      // The questions' text is Accent before and after: they inherit it from the rule.
      const plain = await move("questions", accordion({ ...BRAND, lookColor: "accent" }));
      expect(plain.done).toMatchObject({ moved: 2, keptColours: false });
    });

    it("leaves colours that its kind's look would bring back others for", async () => {
      const looks = { Heading: BRAND };
      // Without its own, Brand's text colour would come back, and win over the rule.
      const chosen = await moveWith(looks, "a", heading("a", { lookColor: "accent" }));
      expect(chosen).toEqual({ done: STAYS, rule: [], left: ["lookColor"] });
      const surface = await moveWith(looks, "a", heading("a", { lookBackground: "base-200" }));
      expect(surface.done).toEqual(STAYS);
      // One with nothing to bring back moves.
      const sized = { Heading: { lookSize: "l" } };
      const plain = await moveWith(sized, "a", heading("a", { lookColor: "accent" }));
      expect(plain.done).toMatchObject({ moved: 1, keptColours: false });
    });

    it("never takes the text's colour of an element inside for the section's own", async () => {
      // Over a picture the section's Brand has no text colour of its own to move.
      const picture = { ...BRAND, backgroundImage: { mediaId: "photo" }, lookOpacity: "50" };
      const { done } = await move("s", section("s", picture, heading("a", BRAND)));
      expect(done).toMatchObject({ kept: 0 });
    });
  });

  it("sends the pictures the site has, or one of its own components with a picture is left out (#2163)", async () => {
    const cake = testImage("cake");
    const { session } = setUp([heading("hours", { lookBackground: "primary" })], "", {
      media: { [cake.id]: cake },
    });
    session.select("hours");
    const sent = api("bg-primary!");

    await moveLookToCss(session, sent);

    const { width, height } = cake;
    // Each time: with its colours, and without them (#2974).
    const sizes = vi.mocked(sent.itemHtml).mock.calls.map(([request]) => request.sizes);
    expect(sizes.length).toBeGreaterThan(1);
    for (const each of sizes) expect(each).toEqual({ cake: { width, height } });
  });

  it("says when there's no look of its own to move", async () => {
    const { session, labels } = setUp([heading("hours")]);
    session.select("hours");

    expect(await moveLookToCss(session, api(""))).toMatchObject({ refused: expect.any(String) });
    expect(labels()).toEqual([]);
  });
});

describe("a class given to an element whose root is drawn by something else (#3202)", () => {
  const LOOK = ["shadow-lg!", "rounded-box!"];
  /** The element `id` of the site's home page, as the export draws it, not a made-up one. */
  const drawn = (site: SiteDoc, id: string) => {
    const content = site.pages[site.homePageId]?.doc.content ?? [];
    const node = findNode(content, (each) => each.props.id === id);
    return node === undefined ? "" : renderNodesToHtml([node], siteLibrary, EDITOR_RENDER_CONTEXT);
  };
  const real = (session: ReturnType<typeof setUp>["session"]): ItemCssApi => ({
    ...worker("", LOOK),
    itemHtml: async ({ nodeId }) => ({
      status: "html",
      html: drawn(session.history.document.getState(), nodeId),
    }),
  });
  /** The classes the export writes on the element `id`. */
  const exported = (session: ReturnType<typeof setUp>["session"], id: string) =>
    drawn(session.history.document.getState(), id)
      .match(/^<[a-z][^>]* class="([^"]*)"/)?.[1]
      ?.split(" ") ?? [];
  const list = (props: Record<string, unknown> = {}) =>
    testNode("List", "list", {
      items: [testNode("ListItem", "first", { text: "Bread" })],
      ...props,
    });

  it("moves a List's look to a rule whose class its exported list has", async () => {
    const { session, css, node } = setUp([list({ lookShadow: "large", lookCorners: "large" })]);
    session.select("list");
    expect(exported(session, "list")).toEqual(expect.arrayContaining(LOOK));

    expect(await moveLookToCss(session, real(session))).toMatchObject({ moved: 2, kept: 0 });

    expect(node("list")?.props.lookShadow).toBeUndefined();
    expect(css()).toContain(".list {\n  --set: 1;\n}");
    expect(exported(session, "list")).toContain("list");
    expect(exported(session, "list")).not.toContain("shadow-lg!");
  });

  it("targets a List's item with a class the exported item has", async () => {
    const { session, css } = setUp([list()]);
    session.select("first");

    expect(await targetSelected(session, real(session))).toHaveProperty("caret");

    const [, name = ""] = css().match(/^\.([a-z0-9-]+) \{/) ?? [];
    expect(name).not.toBe("");
    expect(exported(session, "first")).toContain(name);
  });

  it("gives back a look moved before, when the class never reached the list", () => {
    // What a site has where the look was moved and lost: its settings gone, the rule and class kept.
    const { session, css } = setUp(
      [list({ advanced: { className: "list" } })],
      ".list {\n  box-shadow: 0 1px 2px #000;\n}\n",
    );
    expect(css()).toContain(".list {");
    expect(exported(session, "list")).toContain("list");
  });
});
