import { INVERSE_THEME, type NodeDoc } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import type { ComponentLibrary } from "./component-def.js";
import { pageOf } from "./component-test-kit.test-helper.js";
import { SPARE_HEIGHT_CLASSES } from "./frame.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderPage } from "./render-static.js";
import type { RenderContext } from "./schema.js";
import { codeSetsMargins, keepsFlow, spareHeightOf } from "./spare-height.js";
import { withStoredComponents } from "./stored-component.js";

// The end of a page shorter than the window (#2809): which of its sections takes the height left
// over, so a coloured last one is never parted from the Footer by a strip of the page's colour.

/** A Text section, on the page's own colours unless `props` say otherwise. */
const text = (id: string, props: Record<string, unknown> = {}): NodeDoc => ({
  type: "TextSection",
  props: { id, title: "Our story", text: "<p>Since 1998.</p>", ...props },
});
const dark = (id: string, props: Record<string, unknown> = {}) =>
  text(id, { colors: "inverse", ...props });

const spare = (
  content: readonly NodeDoc[],
  context: Pick<RenderContext, "looks" | "striped" | "ownMargins"> = {},
  library: ComponentLibrary = siteLibrary,
) => spareHeightOf({ content }, library, context);
const keeps = (...content: NodeDoc[]) => keepsFlow({ content }, siteLibrary, {});

describe("spareHeightOf (#2809)", () => {
  it("is nothing for a page that ends in its own colour, or has no sections", () => {
    expect(spare([dark("a"), text("b")])).toBeUndefined();
    expect(spare([])).toBeUndefined();
    expect(spare([dark("a", { hidden: true })])).toBeUndefined();
  });

  it.each([
    ["reversed colours", dark("b")],
    ["a background image", text("b", { backgroundImage: { mediaId: "photo" } })],
    ["a background of its own", text("b", { lookBackground: "primary" })],
    ["a gradient", text("b", { lookGradientDirection: "toRight" })],
    ["a frame in a theme colour", { type: "Hero", props: { id: "b", variant: "split" } }],
  ] as const)("goes above a last section with %s", (_what, last) => {
    expect(spare([text("a"), last])).toEqual({ section: "b", grows: false });
  });

  it("goes above the first of the coloured sections a page ends in", () => {
    expect(spare([dark("a"), text("b"), dark("c"), dark("d")])).toEqual({
      section: "c",
      grows: false,
    });
  });

  it("passes over hidden sections", () => {
    expect(spare([text("a"), dark("b"), text("c", { hidden: true })])).toEqual({
      section: "b",
      grows: false,
    });
  });

  it("grows the last section of a page with only coloured ones", () => {
    expect(spare([dark("a")])).toEqual({ section: "a", grows: true });
    expect(spare([dark("a"), dark("b")])).toEqual({ section: "b", grows: true });
  });

  it("counts a section the theme stripes as coloured, never the one after it", () => {
    const two = [text("a"), text("b")];
    expect(spare(two, { striped: true })).toEqual({ section: "b", grows: false });
    expect(spare(two, { striped: false })).toBeUndefined();
    expect(spare([...two, text("c")], { striped: true })).toBeUndefined();
    // Every second section shown: a hidden one isn't on the page to count.
    const hidden = [text("a"), text("b", { hidden: true }), text("c")];
    expect(spare(hidden, { striped: true })).toEqual({ section: "c", grows: false });
  });

  it("follows a look the theme gives the section's kind", () => {
    const looks = { TextSection: { lookBackground: "primary" } };
    expect(spare([text("a")], { looks })).toEqual({ section: "a", grows: true });
  });

  it("passes over Contact buttons, which sit at the screen's corner", () => {
    const buttons = { type: "ContactButtons", props: { id: "buttons" } };
    expect(spare([text("a"), dark("b"), buttons])).toEqual({ section: "b", grows: false });
  });

  it("passes over a component the list hasn't got, which the export leaves out", () => {
    const gone = { type: "Gone", props: { id: "gone" } };
    expect(spare([text("a"), dark("b"), gone])).toEqual({ section: "b", grows: false });
  });

  it("leaves a page whose neighbours' margins merge as it falls", () => {
    const both = [
      text("a", { margin: { bottom: "l" } }),
      text("b", { margin: { top: "s" } }),
      dark("c"),
    ];
    expect(keeps(...both)).toBe(true);
    expect(spare(both)).toBeUndefined();
    // One margin between two sections merges with nothing.
    const one = [text("a", { margin: { bottom: "l" } }), text("b"), dark("c")];
    expect(keeps(...one)).toBe(false);
    expect(spare(one)).toEqual({ section: "c", grows: false });
    const none = [
      text("a", { margin: { bottom: "l" } }),
      text("b", { margin: { top: "none" } }),
      dark("c"),
    ];
    expect(keeps(...none)).toBe(false);
  });

  it("leaves a coloured section with Space outside above it as it falls, on any device", () => {
    expect(spare([text("a"), dark("b", { margin: { top: "l" } })])).toBeUndefined();
    // None, chosen or back to: no space to lose, and `mt-auto` is written after `mt-0`.
    for (const none of ["none", 0]) {
      expect(spare([text("a"), dark("b", { margin: { top: none } })])).toEqual({
        section: "b",
        grows: false,
      });
    }
    // For one device only, its class would win over `mt-auto` there.
    const desktop = { $responsive: { desktop: { top: "none" }, mobile: {} } };
    expect(spare([text("a"), dark("b", { margin: desktop })])).toBeUndefined();
    const phones = { $responsive: { desktop: {}, mobile: { top: "l" } } };
    expect(spare([text("a"), dark("b", { margin: phones })])).toBeUndefined();
    expect(spare([text("a"), dark("b", { margin: { bottom: "l" } })])).toEqual({
      section: "b",
      grows: false,
    });
  });
});

describe("margins a column would change (#2809)", () => {
  it("passes over Custom Code in an item the export leaves out (#2791)", () => {
    const html = "<style>section { margin: 2rem }</style>";
    const holding = (type: string) => ({
      type,
      props: { id: "s", content: [{ type: "CustomCode", props: { id: "c", code: html } }] },
    });
    expect(spare([text("a"), dark("b"), holding("Section")])).toBeUndefined();
    expect(spare([text("a"), dark("b"), holding("Gone")])).toEqual({ section: "b", grows: false });
  });

  const code = { css: "", js: "", head: "", bodyEnd: "" };

  it.each([
    [{ css: "section { max-width: 60rem; margin: 0 auto; }" }],
    [{ css: "section { padding-block: 0 }" }],
    [{ css: "@import 'theme.css';" }],
    [{ js: "section.style.marginTop = '2rem';" }],
    [{ head: '<link rel="stylesheet" href="theme.css">' }],
    [{ bodyEnd: "<style>section { margin: 0 auto }</style>" }],
  ])("finds them in the site's own code: %o", (own) => {
    expect(codeSetsMargins({ ...code, ...own })).toBe(true);
  });

  it("finds none in code that sets no section's", () => {
    expect(codeSetsMargins(undefined)).toBe(false);
    expect(codeSetsMargins({ ...code, css: "section { color: red; padding: 2rem; }" })).toBe(false);
    expect(codeSetsMargins({ ...code, bodyEnd: '<div style="margin: 0">Chat</div>' })).toBe(false);
  });

  it("keeps the pages of a site whose code sets them as they fall", () => {
    expect(spare([text("a"), dark("b")], { ownMargins: true })).toBeUndefined();
    expect(spare([dark("a")], { ownMargins: true })).toBeUndefined();
  });

  it("finds them in a Custom Code element, in the Header and the Footer too, unless hidden", () => {
    const holding = (html: string, props: Record<string, unknown> = {}): NodeDoc => ({
      type: "Section",
      props: {
        id: "s",
        content: [{ type: "CustomCode", props: { id: "c", code: html, ...props } }],
      },
    });
    const style = "<style>section { margin: 0 auto }</style>";
    expect(keeps(holding(style), dark("b"))).toBe(true);
    expect(spare([holding(style), dark("b")])).toBeUndefined();
    expect(keeps(holding(style, { hidden: true }), dark("b"))).toBe(false);
    expect(keeps(holding('<iframe style="margin: 0"></iframe>'), dark("b"))).toBe(false);
    const content = [text("a"), dark("b")];
    for (const around of [{ header: [holding(style)] }, { footer: [holding(style)] }]) {
      expect(spareHeightOf({ content, ...around }, siteLibrary, {})).toBeUndefined();
    }
  });

  it.each([
    "mx-auto max-w-4xl",
    "mt-8",
    "-mt-4",
    "lg:my-2",
    "md:-mb-px",
    "ms-2",
    "[margin:0_auto]",
    "py-0",
    "lg:pt-0",
    "self-center",
    "grow",
    "flex-1",
    "inline-block",
  ])("finds one in the Advanced tab's class %s", (className) => {
    expect(keeps(text("a"), dark("b", { advanced: { className } }))).toBe(true);
  });

  it.each(["shadow-lg", "max-w-4xl", "min-h-screen", "py-20", "mix-blend-multiply", "flex-col"])(
    "finds none in the class %s",
    (className) => {
      expect(keeps(text("a"), dark("b", { advanced: { className } }))).toBe(false);
    },
  );

  it.each([
    { bottom: "none" },
    { top: 0 },
    { $responsive: { desktop: {}, mobile: { top: "none" } } },
  ])("keeps a page with a section its content's margins pass through: %o", (padding) => {
    expect(keeps(text("a", { padding }), dark("b"))).toBe(true);
    expect(keeps(text("a", { padding, hidden: true }), dark("b"))).toBe(false);
  });

  it("keeps a page with an element in no section", () => {
    expect(keeps({ type: "Divider", props: { id: "d" } }, dark("b"))).toBe(true);
  });
});

describe("a rendered page's spare height (#2809)", () => {
  const drawn = (content: readonly NodeDoc[], context: Partial<RenderContext> = {}) =>
    renderPage({ header: [], content, footer: [] }, siteLibrary, {
      ...EDITOR_RENDER_CONTEXT,
      ...context,
    });
  const classesOf = (html: string) =>
    [...pageOf(html).querySelectorAll("section")].map((section) =>
      SPARE_HEIGHT_CLASSES.filter((name) => section.classList.contains(name)),
    );

  it("gives one section the classes, and says main is a column", () => {
    const page = drawn([text("a"), dark("b")]);
    expect(classesOf(page.main)).toEqual([[], ["mt-auto"]]);
    expect(page.mainColumn).toBe(true);
    expect(page.main).toContain(`data-theme="${INVERSE_THEME}"`);
    const only = drawn([dark("a"), dark("b")]);
    expect(classesOf(only.main)).toEqual([[], ["grow", "content-center"]]);
  });

  it("changes nothing on a page that ends in its own colour, whatever page the context was for", () => {
    const page = drawn([dark("a"), text("b")], {
      spareHeight: { section: "b", grows: false },
    });
    expect(classesOf(page.main)).toEqual([[], []]);
    expect(page.mainColumn).toBe(false);
  });
});

describe("a section of the site's own components on a short page (C5, #2163)", () => {
  const banner = testComponent("banner0000000000", { place: "section" });
  const library = withStoredComponents(siteLibrary, [banner], () => () => ({
    html: '<div class="bg-primary">Hi</div>',
  }));
  const own = (id: string) => testNode(banner.type, id);

  it("follows the Footer, as only its HTML knows its colour, the space going above it", () => {
    expect(spare([text("a"), own("b")], {}, library)).toEqual({ section: "b", grows: false });
    expect(spare([text("a"), own("b"), dark("c")], {}, library)).toEqual({
      section: "b",
      grows: false,
    });
  });

  it("never grows, as the space in it would be the page's colour", () => {
    expect(spare([own("a")], {}, library)).toBeUndefined();
    expect(spare([own("a"), dark("b")], {}, library)).toEqual({ section: "b", grows: true });
  });

  it("counts for the theme's stripes", () => {
    const striped = { striped: true };
    expect(spare([own("a"), text("b")], striped, library)).toEqual({ section: "b", grows: true });
    expect(spare([text("a"), own("b"), text("c")], striped, library)).toBeUndefined();
  });

  it("is written with what moves it down", () => {
    const page = { header: [], content: [text("a"), own("b")], footer: [] };
    const { main, mainColumn } = renderPage(page, library, EDITOR_RENDER_CONTEXT);
    expect(mainColumn).toBe(true);
    expect(main).toMatch(/<section class="wf-own [^"]* mt-auto">/);
  });
});
