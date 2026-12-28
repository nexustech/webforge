import { describe, expect, it } from "vitest";
import { boxPxRules } from "../box-classes.js";
import { fieldsHiddenBy } from "../component-def.js";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import type { RenderContext, ResolvedImage } from "../schema.js";
import { heroImageFit } from "./hero.js";
import { siteLibrary } from "./index.js";

// How a Hero's image fits (#1587, #1588): beside the text, its own shape or filling its half;
// behind it, edge to edge or inset.

const photo: ResolvedImage = {
  sources: [],
  src: "photo.jpg",
  fallback: { type: "image/jpeg", srcset: "photo.jpg 1500w" },
  width: 1500,
  height: 1000,
  alt: "",
  objectPosition: "20% 30%",
};
const drawing = (image: ResolvedImage | null): RenderContext => ({
  ...EDITOR_RENDER_CONTEXT,
  image: () => image,
});
const image = { mediaId: "photo" };

const html = (props: Record<string, unknown>, shown: ResolvedImage | null = photo) =>
  renderComponent("Hero", { image, ...props }, drawing(shown));
const drawn = (props: Record<string, unknown>, shown?: ResolvedImage | null) =>
  pageOf(html(props, shown));
const sizesOf = (props: Record<string, unknown>, shown?: ResolvedImage) =>
  drawn(props, shown).querySelector("img")?.getAttribute("sizes");

const hero = siteLibrary.components.Hero;
if (hero === undefined) throw new Error("No Hero");

describe("heroImageFit", () => {
  it("is the layout's own first choice, whatever is kept from another layout", () => {
    expect(heroImageFit({ variant: "split", image })).toBe("own");
    expect(heroImageFit({ variant: "split", image, imageFit: "half" })).toBe("half");
    expect(heroImageFit({ variant: "split", image, imageFit: "inset" })).toBe("own");
    expect(heroImageFit({ variant: "background", image, imageFit: "own" })).toBe("edge");
    expect(heroImageFit({ variant: "background", image, imageFit: "inset" })).toBe("inset");
  });

  it("is none in a layout that decides, or without an image", () => {
    expect(heroImageFit({ variant: "centred", image, imageFit: "half" })).toBeUndefined();
    expect(heroImageFit({ variant: "minimal", image, imageFit: "half" })).toBeUndefined();
    expect(heroImageFit({ variant: "split", imageFit: "half" })).toBeUndefined();
  });
});

describe("Image fit in the Edit panel", () => {
  const shown = (values: Record<string, unknown>) =>
    !fieldsHiddenBy(hero, { ...hero.defaults, ...values }).has("imageFit");

  it("shows in the two layouts with a choice, once there is an image", () => {
    expect(shown({ variant: "split", image })).toBe(true);
    expect(shown({ variant: "background", image })).toBe(true);
    expect(shown({ variant: "split" })).toBe(false);
    expect(shown({ variant: "centred", image })).toBe(false);
    expect(shown({ variant: "minimal", image })).toBe(false);
  });

  it("offers each layout its own two", () => {
    const field = hero.fields.imageFit;
    const offered = (variant: string) =>
      field?.kind === "select" ? field.offered?.({ variant }) : undefined;
    expect(offered("split")).toEqual(["own", "half"]);
    expect(offered("background")).toEqual(["edge", "inset"]);
  });
});

describe("a Hero saved before Image fit", () => {
  it("draws as it did, in every layout, and with a choice of another layout kept", () => {
    for (const variant of ["split", "centred", "background", "minimal"]) {
      const before = html({ variant, imageFit: undefined });
      expect(html({ variant }), variant).toBe(before);
      const other = variant === "split" ? "inset" : "half";
      expect(html({ variant, imageFit: other }), variant).toBe(before);
    }
  });
});

describe("an image that fills its half (#1587)", () => {
  const half = { variant: "split", imageFit: "half" };

  it("asks for a file as wide as it shows, cropped to the half's height", () => {
    // 3:2, so 150% of the window's height wide at Whole screen, and 9/8 of a phone's width at 4:3.
    expect(sizesOf({ ...half, height: "screen" })).toBe(
      "(min-width: 768px) max(50vw, 150vh), 113vw",
    );
    expect(sizesOf({ ...half, height: "tall" })).toBe("(min-width: 768px) max(50vw, 105vh), 113vw");
    expect(sizesOf(half)).toBe("(min-width: 768px) max(50vw, 960px), 113vw");
    // A portrait photo is cut from top to bottom on a phone, never wider than the window.
    expect(sizesOf(half, { ...photo, width: 1000, height: 1500 })).toBe(
      "(min-width: 768px) max(50vw, 427px), 100vw",
    );
  });

  it("keeps the focal point, and a crop's shape doesn't outrank the half's", () => {
    const style = drawn(half, { ...photo, aspectRatio: "1 / 1" })
      .querySelector("img")
      ?.getAttribute("style");
    expect(style).toContain("object-position:20% 30%");
    expect(style).not.toMatch(/(^|;)aspect-ratio/);
  });

  it("puts the section's padding round the text, and the image first in the page", () => {
    const section = drawn({ ...half, padding: { top: 24 } }).querySelector("section");
    expect(section?.className).not.toMatch(/\bp[tby]-/);
    expect(section?.firstElementChild?.tagName).toBe("PICTURE");
    expect(section?.lastElementChild?.className).toContain("pt-[24px]");
  });

  it("keeps the text off the image where the left Space inside is wider (#1587)", () => {
    const text = (padding: unknown) =>
      drawn({ ...half, padding }).querySelector("h1")?.parentElement?.parentElement?.className;
    expect(text(undefined)).toContain("md:w-1/2 md:pr-[40px]");
    expect(text({ right: 200 })).toContain("md:w-1/2 md:pr-[40px]");
    // Half of what the left has over the right's 16 px, besides the gap of 40.
    expect(text({ left: 200 })).toContain("md:w-1/2 md:pr-[132px]");
    expect(text({ left: "xl", right: "none" })).toContain("md:pr-[104px]");
    expect(text({ $responsive: { desktop: { left: 300 }, tablet: { left: "s" } } })).toContain(
      "md:pr-[48px] lg:pr-[182px]",
    );
  });

  it("says every class its gap is drawn with, each one the canvas can lay over its CSS at once", () => {
    const { Hero } = siteLibrary.components;
    const follows = (padding: unknown, values: Record<string, unknown> = half) =>
      Hero?.followsPadding?.({ ...Hero.defaults, image: { mediaId: "photo" }, ...values, padding });
    // Even, wider on the left as a handle takes it there, a value per device, and back again.
    for (const padding of [
      undefined,
      {},
      { left: "xl", right: "xl" },
      { left: "xl", right: "none" },
      { left: 17 },
      { left: 200 },
      { right: 200 },
      { $responsive: { desktop: { left: 300 }, tablet: { left: "s" } } },
      { $responsive: { desktop: {}, tablet: { left: 200 } } },
    ]) {
      const text = drawn({ ...half, padding }).querySelector("h1")?.parentElement?.parentElement;
      const gap = [...(text?.classList ?? [])].filter((each) => /(^|:)p[rx]-/.test(each));
      expect(gap.length, JSON.stringify(padding)).toBeGreaterThan(0);
      expect(follows(padding)).toEqual(gap);
      for (const each of gap) {
        expect(boxPxRules([each]), each).toContain("padding-right: ");
      }
    }
    expect(follows({ left: 200 }, { variant: "split", imageFit: "own" })).toEqual([]);
    expect(follows({ left: 200 }, { ...half, image: null })).toEqual([]);
  });

  it("gives the text the whole width once its image has gone from Media", () => {
    expect(html(half, null)).not.toContain("md:w-1/2");
    expect(html(half)).toContain("md:w-1/2");
  });
});

describe("an inset image (#1588)", () => {
  const inset = { variant: "background", imageFit: "inset" };

  it("draws the image, its gradient, its overlay and the text in one card on the page's colour", () => {
    const section = drawn({ ...inset, lookGradientDirection: "toBottom" }).querySelector("section");
    const card = section?.firstElementChild;
    expect(section?.children).toHaveLength(1);
    expect(section?.classList.contains("bg-base-100")).toBe(true);
    expect(card?.classList.contains("rounded-box")).toBe(true);
    expect(card?.classList.contains("overflow-hidden")).toBe(true);
    expect([...(card?.children ?? [])].map((each) => each.tagName)).toEqual([
      "PICTURE",
      "DIV",
      "DIV",
      "DIV",
    ]);
    expect(card?.querySelector("h1")).not.toBeNull();
  });

  it("asks for the window less its margins", () => {
    expect(sizesOf(inset)).toBe("(min-width: 1024px) calc(100vw - 48px), calc(100vw - 32px)");
    expect(sizesOf({ variant: "background" })).toBe("100vw");
  });

  it("keeps the text at the bottom of the card when asked", () => {
    const card = drawn({ ...inset, textPlace: "bottom" }).querySelector("section > div");
    expect(card?.classList.contains("items-end")).toBe(true);
  });
});
