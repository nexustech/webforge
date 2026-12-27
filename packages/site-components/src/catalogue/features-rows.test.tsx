import {
  PICTURE_PLACE_CLASS,
  PICTURE_ROW_CLASS,
  PICTURE_ROWS_CLASS,
  PICTURE_ROWS_RIGHT_CLASS,
} from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { fieldsHiddenBy } from "../component-def.js";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { mediaUsedBy } from "../render-static.js";
import type { RenderContext, ResolvedImage } from "../schema.js";
import { siteLibrary } from "./index.js";

// The Features section's Rows layout (#1635): an image beside each feature's text. Which side each
// is on is the stylesheet's to say (`pictureRowRules` in themes): `export/feature-rows.spec.ts` and
// `app/feature-rows.spec.ts` measure it.

const shot = (width: number, height: number): ResolvedImage => ({
  sources: [],
  src: "shot.jpg",
  fallback: { type: "image/jpeg", srcset: `shot.jpg ${width}w` },
  width,
  height,
  alt: "Our shop",
});
/** Draws every image but `gone`, which has been deleted from Media. */
const site: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: (id) => (id === "gone" ? null : id === "tall" ? shot(1280, 5000) : shot(1440, 900)),
};
const canvas: RenderContext = { ...site, emptyImage: () => "No image yet" };

const feature = (id: string, mediaId?: string) =>
  testNode("Feature", id, {
    icon: "clock",
    title: `Title ${id}`,
    text: `<p>Text ${id}</p>`,
    ...(mediaId === undefined ? {} : { image: { mediaId } }),
  });
const three = [feature("a", "wide"), feature("b"), feature("c", "gone"), feature("d", "tall")];

const drawn = (props: Record<string, unknown> = {}, context = site) =>
  pageOf(renderComponent("Features", { variant: "rows", items: three, ...props }, context));
const sizesOf = (props: Record<string, unknown> = {}) =>
  [...drawn(props).querySelectorAll("img")].map((each) => each.getAttribute("sizes"));

const definition = (type: string) => {
  const def = siteLibrary.components[type];
  if (def === undefined) throw new Error(`No ${type}`);
  return def;
};

describe("Features in rows (#1635)", () => {
  it("has each title, then its text, then its image, in the page's order", () => {
    const [first] = drawn().querySelectorAll(".site-feature");

    expect(first?.className.split(" ")).toContain(PICTURE_ROW_CLASS);
    expect([...(first?.querySelectorAll("h3, p, img") ?? [])].map((each) => each.tagName)).toEqual([
      "H3",
      "P",
      "IMG",
    ]);
    expect(first?.querySelector("img")?.getAttribute("alt")).toBe("Our shop");
    // The image takes the icon's place.
    expect(first?.querySelector("svg")).toBeNull();
  });

  it("draws a feature without an image, or whose image has gone, as its icon and text across", () => {
    const [, none, gone] = drawn().querySelectorAll(".site-feature");

    for (const item of [none, gone]) {
      expect(item?.className).toBe("site-feature");
      expect(item?.querySelector("svg")).not.toBeNull();
      expect(item?.querySelector("img")).toBeNull();
    }
  });

  it("starts the turns on the left, or on the right when asked", () => {
    const list = (props: Record<string, unknown>) =>
      drawn(props).querySelector(".site-feature")?.parentElement?.className.split(" ");

    expect(list({})).toContain(PICTURE_ROWS_CLASS);
    expect(list({})).not.toContain(PICTURE_ROWS_RIGHT_CLASS);
    expect(list({ firstImageRight: true })).toContain(PICTURE_ROWS_RIGHT_CLASS);
    expect(list({ firstImageRight: true })).not.toContain(PICTURE_ROWS_CLASS);
  });

  it("frames every image alike, or none", () => {
    expect(drawn({ frame: "phone" }).querySelectorAll(".border-10")).toHaveLength(2);
    expect(
      drawn({ frame: "browser" }).querySelectorAll('[aria-hidden="true"] > span'),
    ).toHaveLength(6);
    expect(drawn().querySelectorAll(".border-10, .border-b")).toHaveLength(0);
  });

  it("asks for a file as wide as half the row, or as the image's most height leaves it", () => {
    // Wide's 1152 px: half is 576. 512 px high, 1440 × 900 is 820 wide and 1280 × 5000 is 132.
    expect(sizesOf()).toEqual([
      "(min-width: 1024px) 576px, (min-width: 768px) min(820px, 50vw), min(820px, 100vw)",
      "(min-width: 1024px) 132px, (min-width: 768px) min(132px, 50vw), min(132px, 100vw)",
    ]);
    // In a browser window the tall one is cut square, as wide as the window.
    expect(sizesOf({ frame: "browser" })).toEqual([
      "(min-width: 1024px) 576px, (min-width: 768px) 50vw, 100vw",
      "(min-width: 1024px) 576px, (min-width: 768px) 50vw, 100vw",
    ]);
  });

  it("keeps a tall image to its most height by its width, there before it loads", () => {
    const places = [...drawn().querySelectorAll("img")].map((each) =>
      each.closest("picture")?.parentElement?.getAttribute("style"),
    );
    // 512 px high: 1440 × 900, and 1280 × 5000.
    expect(places).toEqual(["max-width:820px", "max-width:132px"]);
  });

  it("puts the hover effect on the image, with its frame, and offers no Underline", () => {
    for (const frame of ["none", "browser", "phone"]) {
      const [first] = drawn({ frame, hover: "lift" }).querySelectorAll(".site-feature");
      const lifted = [...(first?.querySelectorAll("*") ?? [])].filter((each) =>
        each.className.includes("hover:-translate-y-1"),
      );
      expect(lifted, frame).toHaveLength(1);
      expect(lifted[0]?.textContent).toBe("");
    }
    const { hover } = definition("Features").fields;
    const offered = (variant: string) =>
      hover?.kind === "select" ? hover.offered?.({ variant }) : [];
    expect(offered("rows")).not.toContain("underline");
    expect(offered("rows")).toContain("lift");
    expect(offered("cards")).toBeUndefined();
  });
});

describe("the settings Rows has", () => {
  it("shows Frame and First image on the right in Rows only, and Card height in Cards", () => {
    const shown = (variant: string) => {
      const off = fieldsHiddenBy(definition("Features"), { variant });
      return ["frame", "firstImageRight", "cardHeight"].filter((name) => !off.has(name));
    };
    expect(shown("rows")).toEqual(["frame", "firstImageRight"]);
    expect(shown("cards")).toEqual(["cardHeight"]);
    expect(shown("centred")).toEqual([]);
    expect(shown("list")).toEqual([]);
  });

  it("shows a feature's Image in Rows only, and leaves a kept one out of the other layouts", () => {
    const hides = (variant: string) =>
      fieldsHiddenBy(
        definition("Feature"),
        {},
        { menuLinksToSections: false, parent: { type: "Features", values: { variant } } },
      ).has("image");
    expect(hides("rows")).toBe(false);
    for (const variant of ["cards", "centred", "list"]) {
      expect(hides(variant), variant).toBe(true);
      expect(drawn({ variant }).querySelector("img"), variant).toBeNull();
    }
    const used = (props: Record<string, unknown>) =>
      [...mediaUsedBy([testNode("Features", "f", { items: three, ...props })], siteLibrary)].sort();
    expect(used({ variant: "rows" })).toEqual(["gone", "tall", "wide"]);
    expect(used({ variant: "list" })).toEqual([]);
    // Saved with no layout, it draws as cards.
    expect(used({})).toEqual([]);
  });
});

describe("Rows on the canvas before its images", () => {
  const places = (items: readonly unknown[]) =>
    drawn({ items }, canvas).querySelectorAll(`.${PICTURE_PLACE_CLASS}`);

  it("shows a place for each image, which goes once any feature has one", () => {
    const [first] = places([feature("a"), feature("b")]);

    expect(places([feature("a"), feature("b")])).toHaveLength(2);
    expect(first?.textContent).toContain("No image yet");
    // The list's group hides them once a row has an image: `app/feature-rows.spec.ts` sees it.
    const hint = [...(first?.querySelectorAll("div") ?? [])].at(-1);
    expect(hint?.className).toContain(`group-has-[.${PICTURE_ROW_CLASS}]/rows:hidden`);
    expect(first?.parentElement?.className.split(" ")).toContain("group/rows");
  });

  it("writes none of it in the export", () => {
    const html = renderComponent("Features", { variant: "rows", items: [feature("a")] }, site);

    expect(html).not.toContain(PICTURE_PLACE_CLASS);
    expect(html).not.toContain("group/rows");
    expect(html).not.toContain("No image yet");
  });
});
