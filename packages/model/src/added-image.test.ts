import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addedImage, lighterSize, MAX_ADDED_PIXELS, sniffWebp, usableSize } from "./added-image.js";
import { exportedFit, heightAtWidth, MAX_IMAGE_PIXELS, sniffImage } from "./image-size.js";
import {
  cmykJpeg,
  jpegHeader,
  pngHeader,
  webpChunk,
  webpExtended,
  webpOf,
  webpPicture,
  withOrientation,
  withPngOrientation,
  withWebpOrientation,
} from "./testing.js";

const size = (width: number, height: number) => ({ width, height });

describe("usableSize (#2861)", () => {
  it.each([
    ["a photo", size(4000, 3000), size(4000, 3000)],
    ["one of 50 megapixels", size(10_000, 5000), size(10_000, 5000)],
    ["one of 108 megapixels", size(12_000, 9000), size(5656, 4242)],
    ["a screenshot of a long page", size(640, 20_000), size(524, 16_375)],
    ["a panorama wider than a canvas", size(60_000, 1000), size(16_383, 273)],
    // Under 50 megapixels first, and still too tall: both limits, in turn.
    ["one both too large and too tall", size(2000, 40_000), size(819, 16_380)],
    // Exported whole it's 1,920 wide and fits; cropped narrower than that, it wouldn't.
    ["a wide screenshot of a long page", size(2880, 17_000), size(2775, 16_380)],
    ["a line too thin for any width", size(1, 20_000), undefined],
  ])("gives %s the size it's used at", (_name, given, used) => {
    expect(usableSize(given)).toEqual(used);
  });

  it("gives a size a site can use, the same shape, that stays as it is when asked again", () => {
    const side = fc.integer({ min: 1, max: 200_000 });
    fc.assert(
      fc.property(side, side, (width, height) => {
        const given = size(width, height);
        const used = usableSize(given);
        if (used === undefined) {
          expect(height / width).toBeGreaterThan(16_000);
          return;
        }
        expect(used.width * used.height).toBeLessThanOrEqual(MAX_IMAGE_PIXELS);
        for (const cropped of [1, 0.5, 0.1, 0]) {
          const crop = { x: 0, y: 0, width: cropped, height: 1 };
          expect(exportedFit(used, crop), `${cropped} of its width`).toEqual({ tooTall: false });
        }
        expect(used.width).toBeLessThanOrEqual(width);
        if (width * height > MAX_IMAGE_PIXELS) {
          expect(used.width * used.height).toBeLessThanOrEqual(24_000_000);
        }
        if (used.width !== width) expect(used.height).toBe(heightAtWidth(given, used.width));
        else expect(used).toEqual(given);
        expect(usableSize(used)).toEqual(used);
      }),
    );
  });
});

describe("sniffWebp (#2861)", () => {
  const still = { orientation: 1, animated: false, lossless: false, transparent: false };

  it("reads a photo's, a logo's and a moving picture's header", () => {
    expect(sniffWebp(webpOf(webpPicture(800, 600)))).toEqual({ ...still, ...size(800, 600) });
    expect(sniffWebp(webpOf(webpPicture(300, 200, { lossless: true, transparent: true })))).toEqual(
      { ...still, ...size(300, 200), lossless: true, transparent: true },
    );
    // A photo's transparency comes in a chunk of its own, before its picture.
    expect(
      sniffWebp(
        webpOf(
          webpExtended(800, 600, 0x10),
          webpChunk("ALPH", new Uint8Array(3)),
          webpPicture(800, 600),
        ),
      ),
    ).toEqual({ ...still, ...size(800, 600), transparent: true });
    expect(sniffWebp(webpOf(webpExtended(70_000, 600, 0x02)))).toEqual({
      ...still,
      ...size(70_000, 600),
      animated: true,
    });
  });

  it("gives the size a turned one is shown at, and its turn", () => {
    const turned = (orientation: number) =>
      sniffWebp(withWebpOrientation(webpOf(webpPicture(800, 600)), size(800, 600), orientation));
    expect(turned(6)).toEqual({ ...still, ...size(600, 800), orientation: 6 });
    expect(turned(3)).toEqual({ ...still, ...size(800, 600), orientation: 3 });
    // No orientation there is.
    expect(turned(9)).toEqual({ ...still, ...size(800, 600) });
  });

  it("takes nothing cut short, of another kind, or whose picture isn't the size it says", () => {
    const whole = webpOf(webpPicture(800, 600));
    for (const bytes of [
      new Uint8Array(),
      new Uint8Array([0xff, 0xd8, 0xff]),
      whole.subarray(0, 24),
      webpOf(),
      webpOf(webpExtended(800, 600)),
      webpOf(webpExtended(80, 60), webpPicture(8000, 6000)),
      webpOf(webpPicture(0, 600)),
      webpOf(webpChunk("VP8L", new Uint8Array(10))),
      webpOf(webpChunk("VP8 ", new Uint8Array(10))),
    ]) {
      expect(sniffWebp(bytes)).toBeUndefined();
    }
  });

  it("stops after a few chunks, however many a file has", () => {
    const many = Array.from({ length: 70 }, () => webpChunk("junk", new Uint8Array()));
    expect(sniffWebp(webpOf(...many, webpPicture(800, 600)))).toBeUndefined();
  });
});

describe("addedImage (#2861)", () => {
  const becomes = (bytes: Uint8Array) => {
    const added = addedImage(bytes);
    return added?.status === "convert" ? added.to : added;
  };

  it("stores a picture a site can use as it is", () => {
    expect(becomes(pngHeader(4000, 3000))).toEqual({ status: "as-is" });
    expect(becomes(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBeUndefined();
  });

  it("makes one too large or too tall smaller, as the type it is", () => {
    const png = { mimeType: "image/png", orientation: 1 };
    expect(becomes(pngHeader(12_000, 9000))).toEqual({
      ...png,
      ...size(5656, 4242),
      why: { type: false, size: "large" },
    });
    expect(becomes(pngHeader(640, 20_000))).toEqual({
      ...png,
      ...size(524, 16_375),
      why: { type: false, size: "tall" },
    });
    // Over both limits, its height is what decided: a page 40,000 pixels tall loses its writing.
    expect(becomes(pngHeader(1440, 40_000))).toMatchObject({
      height: expect.toSatisfy((height: number) => height > 16_000 && height <= 16_383),
      why: { type: false, size: "tall" },
    });
    // Tall too, but fewer pixels alone made it fit.
    expect(becomes(pngHeader(5000, 20_000))).toMatchObject({ why: { type: false, size: "large" } });
    // The size it's shown at counts: Chromium turns it as it's decoded.
    expect(becomes(withPngOrientation(pngHeader(20_000, 640), 6))).toEqual({
      ...png,
      ...size(524, 16_375),
      why: { type: false, size: "tall" },
    });
  });

  it("gives a JPEG with a damaged orientation the shape Chromium shows, which converts it", () => {
    const large = jpegHeader(12_000, 9000);
    const upright = { ...size(4242, 5656) };
    const asStored = { ...size(5656, 4242) };
    expect(becomes(withOrientation(large, 6))).toMatchObject(upright);
    // Its type a long, not a short: the export turns it, and Chromium doesn't.
    const long = withOrientation(large, 6);
    long[2 + 10 + 13] = 4;
    expect(sniffImage(long)).toMatchObject(size(9000, 12_000));
    expect(becomes(long)).toMatchObject(asStored);
    // Only the first EXIF counts for Chromium, even one that gives none.
    expect(becomes(withOrientation(withOrientation(large, 6), 0))).toMatchObject(asStored);
    expect(becomes(withOrientation(withOrientation(large, 1), 6))).toMatchObject(upright);
  });

  it("makes a WebP a JPEG, or a PNG when it's transparent or saved without loss", () => {
    const why = { type: true };
    const photo = { ...size(800, 600), orientation: 1, why };
    expect(becomes(webpOf(webpPicture(800, 600)))).toEqual({ ...photo, mimeType: "image/jpeg" });
    expect(becomes(webpOf(webpPicture(800, 600, { lossless: true })))).toEqual({
      ...photo,
      mimeType: "image/png",
    });
    expect(
      becomes(
        webpOf(
          webpExtended(800, 600, 0x10),
          webpChunk("ALPH", new Uint8Array(2)),
          webpPicture(800, 600),
        ),
      ),
    ).toEqual({ ...photo, mimeType: "image/png" });
    expect(becomes(webpOf(webpPicture(12_000, 9000)))).toEqual({
      mimeType: "image/jpeg",
      ...size(5656, 4242),
      orientation: 1,
      why: { type: true, size: "large" },
    });
  });

  it("refuses one over 200 megapixels, too thin for any size, or moving", () => {
    const tooLarge = { status: "refused", reason: "too-large" };
    expect(MAX_ADDED_PIXELS).toBe(200_000_000);
    expect(becomes(pngHeader(20_000, 10_000))).not.toEqual(tooLarge);
    expect(becomes(pngHeader(20_000, 10_001))).toEqual(tooLarge);
    expect(becomes(pngHeader(1, 20_000))).toEqual({ status: "refused", reason: "too-thin" });
    // One it can't read is a WebP all the same.
    expect(becomes(webpOf())).toEqual({ status: "refused", reason: "unreadable" });
    expect(becomes(webpOf(webpExtended(80, 60, 0x02)))).toEqual({
      status: "refused",
      reason: "animated",
    });
  });
});

describe("lighterSize (#2861)", () => {
  it("is half the picture's pixels, 24 megapixels at most, in its shape", () => {
    expect(lighterSize(size(6000, 4000))).toEqual(size(4242, 2828));
    expect(lighterSize(size(9000, 5000))).toEqual(size(6363, 3535));
    expect(lighterSize(size(8000, 6250))).toEqual(size(5542, 4330));
  });
});

describe("addedImage, in print colours (#2880)", () => {
  it("makes a CMYK JPEG an ordinary one, its size kept unless that has to change too", () => {
    expect(addedImage(cmykJpeg(4, 2, [0, 0, 0, 0]))).toEqual({
      status: "convert",
      to: {
        mimeType: "image/jpeg",
        width: 32,
        height: 16,
        orientation: 1,
        why: { type: false, printColours: true },
      },
    });
    const claimed = (width: number, height: number) => {
      const jpeg = new Uint8Array(cmykJpeg(1, 1, [0, 0, 0, 0]));
      const frame = jpeg.findIndex((byte, at) => byte === 0xff && jpeg[at + 1] === 0xc0);
      jpeg.set([height >> 8, height & 0xff, width >> 8, width & 0xff], frame + 5);
      return jpeg;
    };
    expect(addedImage(claimed(12_000, 9000))).toMatchObject({
      to: { width: 5656, height: 4242, why: { printColours: true, size: "large" } },
    });
    expect(addedImage(claimed(20_000, 20_000))).toEqual({ status: "refused", reason: "too-large" });
  });
});
