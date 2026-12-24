import { INVERSE_THEME, type NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import type { ComponentLibrary } from "./component-def.js";
import { pageOf } from "./component-test-kit.test-helper.js";
import { SPARE_HEIGHT_CLASSES } from "./frame.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderPage } from "./render-static.js";
import type { RenderContext } from "./schema.js";
import { keepsFlow, setsMargins, spareHeightOf } from "./spare-height.js";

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
) => spareHeightOf(content, library, context);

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
    expect(keepsFlow(both, siteLibrary, {})).toBe(true);
    expect(spare(both)).toBeUndefined();
    // One margin between two sections merges with nothing.
    const one = [text("a", { margin: { bottom: "l" } }), text("b"), dark("c")];
    expect(keepsFlow(one, siteLibrary, {})).toBe(false);
    expect(spare(one)).toEqual({ section: "c", grows: false });
    const none = [
      text("a", { margin: { bottom: "l" } }),
      text("b", { margin: { top: "none" } }),
      dark("c"),
    ];
    expect(keepsFlow(none, siteLibrary, {})).toBe(false);
  });

  it("leaves a coloured section with Space outside above it as it falls, on any device", () => {
    expect(spare([text("a"), dark("b", { margin: { top: "l" } })])).toBeUndefined();
    const phones = { $responsive: { desktop: {}, mobile: { top: "l" } } };
    expect(spare([text("a"), dark("b", { margin: phones })])).toBeUndefined();
    expect(spare([text("a"), dark("b", { margin: { bottom: "l" } })])).toEqual({
      section: "b",
      grows: false,
    });
  });
});

describe("a site whose own CSS sets margins (#2809)", () => {
  it("keeps its pages as they fall, as a column would shrink a section centred with them", () => {
    expect(setsMargins("section { max-width: 60rem; margin: 0 auto; }")).toBe(true);
    expect(setsMargins("section { color: red; }")).toBe(false);
    expect(setsMargins(undefined)).toBe(false);
    expect(spare([text("a"), dark("b")], { ownMargins: true })).toBeUndefined();
    expect(spare([dark("a")], { ownMargins: true })).toBeUndefined();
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
