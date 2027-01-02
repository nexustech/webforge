import type { ImageValue, MediaId } from "@webforge/model";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Picture, PlacedPicture, pictureToDraw, placedPicture } from "./picture.js";
import type { ResolvedImage } from "./schema.js";

const picture: ResolvedImage = {
  sources: [{ type: "image/webp", srcset: "assets/img/bakery-640.webp 640w" }],
  src: "assets/img/bakery-640.jpg",
  fallback: { type: "image/jpeg", srcset: "assets/img/bakery-640.jpg 640w" },
  width: 640,
  height: 427,
  alt: "The bakery",
};

/** A media field's value: the picture placed, and its alt text here if given. */
const placedAs = (mediaId: string, alt?: string): ImageValue => ({
  mediaId: mediaId as MediaId,
  ...(alt === undefined ? {} : { alt }),
});

describe("placedPicture (#1975)", () => {
  it("is the picture Media has for the image placed", () => {
    const image = vi.fn((mediaId: string) => (mediaId === "bakery" ? picture : null));

    expect(placedPicture({ mediaId: "bakery" }, { image })).toBe(picture);
    expect(image).toHaveBeenCalledExactlyOnceWith("bakery");
  });

  it("is none while nothing is placed, without asking Media", () => {
    const image = vi.fn(() => picture);

    expect(placedPicture(undefined, { image })).toBeNull();
    expect(image).not.toHaveBeenCalled();
  });

  it("is none once the picture placed has gone from Media", () => {
    expect(placedPicture({ mediaId: "gone" }, { image: () => null })).toBeNull();
  });
});

describe("PlacedPicture (#1642)", () => {
  const context = { image: (mediaId: string) => (mediaId === "bakery" ? picture : null) };
  const draw = (placed: ImageValue | undefined) =>
    renderToStaticMarkup(<PlacedPicture placed={placed} context={context} sizes="96px" />);
  const altOf = (html: string) => /<img[^>]*\salt="([^"]*)"/.exec(html)?.[1];

  it("draws nothing while no picture is placed, or once it has gone from Media", () => {
    expect(draw(undefined)).toBe("");
    expect(draw(placedAs("gone", "Was here"))).toBe("");
  });

  it("takes the alt text set here, else Media's, and keeps an empty one empty", () => {
    expect(altOf(draw(placedAs("bakery", "Our loaves")))).toBe("Our loaves");
    expect(altOf(draw(placedAs("bakery")))).toBe("The bakery");
    // An empty alt text marks the picture as decorative: Media's mustn't fill it.
    expect(altOf(draw(placedAs("bakery", "")))).toBe("");
  });

  it("is Media's picture drawn by Picture, with every other prop it is given", () => {
    const props = {
      sizes: "96px",
      id: "loaf-image",
      className: "size-24 rounded-full",
    };

    expect(
      renderToStaticMarkup(
        <PlacedPicture placed={placedAs("bakery")} context={context} {...props} />,
      ),
    ).toBe(renderToStaticMarkup(<Picture image={picture} alt="The bakery" {...props} />));
  });
});

describe("pictureToDraw (#1642)", () => {
  it("is Media's picture and its alt text, asking Media once; none without a picture", () => {
    const image = vi.fn((mediaId: string) => (mediaId === "bakery" ? picture : null));

    expect(pictureToDraw(placedAs("bakery", "Our loaves"), { image })).toEqual({
      image: picture,
      alt: "Our loaves",
    });
    expect(image).toHaveBeenCalledOnce();
    expect(pictureToDraw(placedAs("gone"), { image })).toBeNull();
    expect(pictureToDraw(undefined, { image })).toBeNull();
    expect(image).toHaveBeenCalledTimes(2);
  });
});

describe("a cropped picture on the canvas (#3230)", () => {
  const cropped: ResolvedImage = {
    ...picture,
    width: 600,
    height: 120,
    objectViewBox: "inset(10% 0% 60% 0%)",
    objectPosition: "60% 30%",
  };
  const styleOf = (className: string, image = cropped) => {
    const html = renderToStaticMarkup(
      <Picture image={image} alt="" sizes="96px" className={className} />,
    );
    return /\sstyle="([^"]*)"/.exec(html)?.[1] ?? "";
  };
  const plain = "object-position:60% 30%;object-view-box:inset(10% 0% 60% 0%)";

  it("is its crop alone, cut by its classes and nothing else", () => {
    expect(styleOf("h-48 w-full object-cover")).toBe(plain);
    expect(styleOf("h-auto w-full")).toBe(plain);
  });

  it("is masked to the crop where it's shown whole, placed as the crop is", () => {
    const style = styleOf("h-12 w-auto max-w-40 object-contain rounded-box p-2");
    expect(style).toContain("mask:url(");
    expect(style).toContain(encodeURIComponent('viewBox="0 0 600 120"'));
    expect(style).toContain(") 60% 30% / contain no-repeat content-box");
    const centred: ResolvedImage = { ...picture, objectViewBox: "inset(10% 0% 60% 0%)" };
    expect(styleOf("object-contain", centred)).toContain(
      ") 50% 50% / contain no-repeat content-box",
    );
  });

  it.each([
    "object-contain bg-white p-2",
    "object-contain hover:shadow-md",
    "object-contain border",
    "object-contain md:object-cover",
    "object-cover md:object-contain",
    "object-contain object-left",
    "object-contain [object-position:left]",
    "object-contain !bg-white",
    "object-contain shadow!",
    "object-contain [background:#fff]",
  ])("has no mask as %s, which would cut more than the picture", (className) => {
    expect(styleOf(className)).toBe(plain);
  });

  it("has no mask in the export, whose files are cut", () => {
    expect(styleOf("h-12 object-contain", picture)).toBe("");
  });
});
