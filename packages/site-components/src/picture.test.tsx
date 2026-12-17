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
      shaped: true,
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
    // In the export, each ask for a picture gone from Media adds a warning to its report.
    expect(image).toHaveBeenCalledOnce();
    expect(pictureToDraw(placedAs("gone"), { image })).toBeNull();
    expect(pictureToDraw(undefined, { image })).toBeNull();
    expect(image).toHaveBeenCalledTimes(2);
  });
});
