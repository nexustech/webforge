import { t } from "@webforge/i18n/components";
import { describe, expect, it } from "vitest";
import { heroImageFit } from "./catalogue/hero.js";
import { siteLibrary } from "./catalogue/index.js";
import { fieldsHiddenBy } from "./component-def.js";
import { pageOf, renderComponent } from "./component-test-kit.test-helper.js";
import { FOOTER_COLUMN } from "./hidden-fields.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { RenderContext, ResolvedImage } from "./schema.js";

// A frame round a screenshot (#1636): a browser window or a phone, on an Image and a Hero.
// Features' rows are in `catalogue/features-rows.test.tsx`.

const picture = (width: number, height: number, more: Partial<ResolvedImage> = {}) => ({
  sources: [],
  src: "shot.jpg",
  fallback: { type: "image/jpeg" as const, srcset: `shot.jpg ${width}w` },
  width,
  height,
  alt: "Our app",
  ...more,
});
const showing = (image: ResolvedImage | null): RenderContext => ({
  ...EDITOR_RENDER_CONTEXT,
  image: () => image,
});
const image = { mediaId: "shot" };
const wide = picture(1440, 900);
const tall = picture(1280, 5000);
const phone = picture(1170, 2532);

const html = (type: string, props: Record<string, unknown>, shown: ResolvedImage | null = wide) =>
  renderComponent(type, { image, ...props }, showing(shown));
const drawn = (type: string, props: Record<string, unknown>, shown?: ResolvedImage | null) =>
  pageOf(html(type, props, shown));
const img = (type: string, props: Record<string, unknown>, shown?: ResolvedImage) => {
  const found = drawn(type, props, shown).querySelector("img");
  if (found === null) throw new Error("No image drawn");
  return found;
};

const definition = (type: string) => {
  const def = siteLibrary.components[type];
  if (def === undefined) throw new Error(`No ${type}`);
  return def;
};
const hidden = (type: string, values: Record<string, unknown>, parent?: string) =>
  fieldsHiddenBy(
    definition(type),
    { ...definition(type).defaults, ...values },
    {
      menuLinksToSections: false,
      ...(parent === undefined ? {} : { parent: { type: parent, values: {} } }),
    },
  );

describe("a browser window", () => {
  const browser = { frame: "browser" };

  it("has a bar no screen reader hears, over the image at its own shape", () => {
    const figure = drawn("Image", browser).querySelector("figure");
    const bar = figure?.querySelector('[aria-hidden="true"]');

    expect(bar?.querySelectorAll("span")).toHaveLength(3);
    expect(bar?.textContent).toBe("");
    expect(figure?.querySelector("img")?.getAttribute("alt")).toBe("Our app");
    expect(img("Image", browser).getAttribute("style")).toBeNull();
  });

  it("cuts an image taller than it is wide square, from its top", () => {
    const style = img("Image", browser, tall).style;

    expect(style.aspectRatio).toBe("1 / 1");
    expect(style.objectFit).toBe("cover");
    expect(style.objectPosition).toBe("50% 0%");
  });

  it("asks for the file the same image asks for without one", () => {
    for (const width of ["full", "medium"]) {
      const plain = img("Image", { width }).getAttribute("sizes");
      expect(img("Image", { width, ...browser }).getAttribute("sizes")).toBe(plain);
      expect(img("Image", { width, ...browser }, tall).getAttribute("sizes")).toBe(
        img("Image", { width }, tall).getAttribute("sizes"),
      );
    }
  });
});

describe("a phone", () => {
  it("cuts any image to a phone's screen, from its top, at the width it shows", () => {
    const own = img("Image", { frame: "phone" }, phone);
    expect(own.style.aspectRatio).toBe("9 / 19.5");
    expect(own.style.objectPosition).toBe("50% 0%");
    expect(own.getAttribute("sizes")).toBe("261px");
    // 1.6 ÷ (9 ÷ 19.5) of the screen's width, to cover its height.
    expect(img("Image", { frame: "phone" }).getAttribute("sizes")).toBe("902px");
  });

  it("is as wide as a phone, whatever the Image's Width, where its Alignment puts it", () => {
    const figure = drawn("Image", { frame: "phone", width: "full", alignment: "right" });
    const classes = figure.querySelector("figure")?.className.split(" ");

    expect(classes).toEqual(expect.arrayContaining(["max-w-70", "ml-auto"]));
    expect(classes).not.toContain("max-w-none");
  });
});

describe("where a framed image is cut", () => {
  it("is at its focal point when it has one", () => {
    const focal = { ...tall, objectPosition: "20% 60%" };
    expect(img("Image", { frame: "browser" }, focal).style.objectPosition).toBe("20% 60%");
    expect(img("Image", { frame: "phone" }, focal).style.objectPosition).toBe("20% 60%");
  });

  it("is from the crop's own top on the canvas, for the frame's shape", () => {
    const asked: number[] = [];
    const cropped = {
      ...tall,
      aspectRatio: "3 / 4",
      objectPosition: "50% 80%",
      fromTop: (ratio: number) => {
        asked.push(ratio);
        return "50% 40%";
      },
    };
    expect(img("Image", { frame: "browser" }, cropped).style.objectPosition).toBe("50% 40%");
    expect(img("Image", { frame: "phone" }, cropped).style.objectPosition).toBe("50% 40%");
    expect(asked).toEqual([1, 9 / 19.5]);
  });
});

describe("the Image element", () => {
  it("draws as it did with no frame, one never set, and one that isn't a frame", () => {
    const before = html("Image", { frame: undefined, shape: "square", rounded: true });
    for (const frame of ["none", "tablet"]) {
      expect(html("Image", { frame, shape: "square", rounded: true })).toBe(before);
    }
  });

  it("lets the frame win over Shape, which says why and keeps its value", () => {
    const shaped = { shape: "square", height: "large", rounded: true };
    expect(html("Image", { frame: "browser", ...shaped })).toBe(
      html("Image", { frame: "browser" }),
    );

    const { shape } = definition("Image").fields;
    expect(shape?.unavailable?.({ frame: "browser", ...shaped })).toBe(
      t("field.imageShape.unavailable"),
    );
    expect(shape?.unavailable?.({ frame: "none", ...shaped })).toBeUndefined();
    expect(shape?.unavailable?.({ ...shaped })).toBeUndefined();
    expect(definition("Image").fields.frame?.unavailable).toBeUndefined();
  });

  it("shows only the settings that do something with its frame", () => {
    const shown = (values: Record<string, unknown>) => {
      const off = hidden("Image", { shape: "height", ...values });
      return ["width", "height", "rounded"].filter((name) => !off.has(name));
    };
    expect(shown({})).toEqual(["width", "height", "rounded"]);
    // Saved before there was a Frame.
    expect(shown({ frame: undefined })).toEqual(["width", "height", "rounded"]);
    expect(shown({ frame: "browser" })).toEqual(["width"]);
    expect(shown({ frame: "phone" })).toEqual([]);
  });

  it("has no frame in a Footer column, where it's a logo", () => {
    expect(hidden("Image", {}, FOOTER_COLUMN).has("frame")).toBe(true);
    expect(hidden("Image", {}).has("frame")).toBe(false);
  });

  it("puts its link and its larger image's round the whole frame, the ring at its corners", () => {
    const link = { kind: "url", href: "https://example.com" };
    for (const [frame, corners] of [
      ["browser", "rounded-box"],
      ["phone", "rounded-[2.5rem]"],
    ]) {
      const linked = drawn("Image", { frame, link }).querySelector("figure > a");
      expect(linked?.className.split(" ")).toContain(corners);
      expect(linked?.querySelector(`:scope > div picture`)).not.toBeNull();
      const larger = drawn("Image", { frame, enlarge: true }).querySelector("figure > a");
      expect(larger?.querySelector(":scope > div picture")).not.toBeNull();
    }
  });

  it("draws nothing without its image, and the canvas's empty place without a frame", () => {
    expect(html("Image", { frame: "phone", image: undefined })).toBe("");
    const canvas = { ...EDITOR_RENDER_CONTEXT, emptyImage: () => "No image yet" };
    const empty = (frame: string) => renderComponent("Image", { frame }, canvas);
    expect(empty("phone")).toBe(empty("none"));
    expect(empty("phone")).toContain("No image yet");
  });
});

describe("the Hero", () => {
  const offered = (values: Record<string, unknown>) => !hidden("Hero", values).has("frame");
  const framed = (values: Record<string, unknown>) =>
    drawn("Hero", { frame: "phone", ...values }).querySelector(".border-10") !== null;

  it("offers and draws a frame beside its text at the image's own shape, and below it", () => {
    for (const [values, expected] of [
      [{ variant: "split" }, true],
      [{ variant: "split", imageFit: "inset" }, true],
      [{ variant: "split", imageFit: "half" }, false],
      [{ variant: "centred" }, true],
      [{ variant: "centred", imageFit: "half" }, true],
      [{ variant: "background" }, false],
      [{ variant: "minimal" }, false],
    ] as const) {
      const said = JSON.stringify(values);
      expect(offered({ image, ...values }), said).toBe(expected);
      expect(framed(values), said).toBe(expected);
    }
    expect(offered({ variant: "centred" })).toBe(false);
    expect(heroImageFit({ variant: "centred", image })).toBeUndefined();
  });

  it("draws as it did with no frame, and one never set", () => {
    for (const variant of ["split", "centred", "background", "minimal"]) {
      const before = html("Hero", { variant, frame: undefined });
      expect(html("Hero", { variant })).toBe(before);
    }
  });

  it("gives the frame the image's shadow, and asks for the same file in a browser window", () => {
    for (const variant of ["split", "centred"]) {
      const page = drawn("Hero", { variant, frame: "browser" });
      expect(page.querySelectorAll(".shadow-lg")).toHaveLength(1);
      expect(page.querySelector("img")?.className).not.toContain("shadow-lg");
      expect(page.querySelector("img")?.getAttribute("sizes")).toBe(
        img("Hero", { variant }).getAttribute("sizes"),
      );
    }
  });
});
