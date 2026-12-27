import { testNode as node } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { renderComponent } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { RenderContext, ResolvedImage } from "./schema.js";

// Which pictures offer the file for across the window (#2812): the only ones that can show wider
// than 1920 px. The export makes that file for these alone.

const setsAt = (widths: string) => ({
  sources: [{ type: "image/webp" as const, srcset: widths }],
  fallback: { type: "image/jpeg" as const, srcset: widths },
});
const photo: ResolvedImage = {
  ...setsAt("a-1920 1920w"),
  windowWide: setsAt("a-1920 1920w, a-2560 2560w"),
  src: "a-1920",
  width: 1920,
  height: 1280,
  alt: "",
};
const context: RenderContext = { ...EDITOR_RENDER_CONTEXT, image: () => photo };
const image = { mediaId: "photo" };

/** How many of its picture's two sets, the WebP's and the fallback's, offer the wide file. */
const offers = (type: string, props: Record<string, unknown>) =>
  renderComponent(type, props, context).match(/a-2560/g)?.length ?? 0;

const inSection = (contentWidth: string, ...content: unknown[]) =>
  offers("Section", { contentWidth, content });
const inColumns = (layout: unknown, child: unknown) =>
  node("Columns", "columns", {
    layout,
    columns: [node("Column", "one", { content: [child] }), node("Column", "two", { content: [] })],
  });

describe("the file for across the window (#2812)", () => {
  it("is offered by a section's background image, whatever its content width", () => {
    for (const contentWidth of ["narrow", "full"]) {
      expect(offers("TextSection", { contentWidth, backgroundImage: image })).toBe(2);
    }
  });

  it("is offered by a Hero's picture behind its text, or centred at Full, not beside its text", () => {
    const hero = (variant: string, contentWidth: string) =>
      offers("Hero", { variant, contentWidth, image });
    expect(hero("background", "wide")).toBe(2);
    expect(hero("centred", "full")).toBe(2);
    expect(hero("centred", "wide")).toBe(0);
    expect(hero("split", "full")).toBe(0);
    // Its half, or a card with a margin, is never as wide as the window (#1587, #1588).
    expect(offers("Hero", { variant: "split", imageFit: "half", image })).toBe(0);
    expect(offers("Hero", { variant: "background", imageFit: "inset", image })).toBe(0);
  });

  it("is offered by an Image nothing holds narrower than the window", () => {
    const picture = (props: Record<string, unknown> = {}) =>
      node("Image", "image", { image, width: "full", ...props });
    expect(offers("Image", { image, width: "full" })).toBe(2);
    expect(inSection("full", picture())).toBe(2);
    expect(inSection("full", picture({ shape: "wide" }))).toBe(2);
    expect(inSection("wide", picture())).toBe(0);
    expect(inSection("full", picture({ width: "large" }))).toBe(0);
    // Its Desktop width counts: a phone has no need of the file.
    const onPhones = { $responsive: { desktop: "large", mobile: "full" } };
    expect(inSection("full", picture({ width: onPhones }))).toBe(0);
    expect(inSection("full", inColumns("equal", picture()))).toBe(0);
    expect(inSection("full", inColumns("stacked", picture()))).toBe(2);
  });

  it("is offered by a Carousel's Images at Full, never by its small photos or logos", () => {
    const slides = [node("CarouselSlide", "slide", { image })];
    const strip = (variant: string) => node("Carousel", "carousel", { variant, slides });
    expect(inSection("full", strip("images"))).toBe(2);
    expect(inSection("wide", strip("images"))).toBe(0);
    expect(inSection("full", inColumns("equal", strip("images")))).toBe(0);
    for (const variant of ["testimonials", "logos"]) {
      expect(inSection("full", strip(variant)), variant).toBe(0);
    }
  });

  it("is never offered by a picture beside text, or by one that has none", () => {
    expect(offers("TextImage", { contentWidth: "full", image })).toBe(0);
    const { windowWide: _none, ...plain } = photo;
    const html = renderComponent(
      "Hero",
      { variant: "background", image },
      { ...context, image: () => plain },
    );
    expect(html).toContain('srcSet="a-1920 1920w"');
  });
});
