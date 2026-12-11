import { describe, expect, it, vi } from "vitest";
import { placedPicture } from "./picture.js";
import type { ResolvedImage } from "./schema.js";

const picture: ResolvedImage = {
  sources: [{ type: "image/webp", srcset: "assets/img/bakery-640.webp 640w" }],
  src: "assets/img/bakery-640.jpg",
  fallback: { type: "image/jpeg", srcset: "assets/img/bakery-640.jpg 640w" },
  width: 640,
  height: 427,
  alt: "The bakery",
};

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
