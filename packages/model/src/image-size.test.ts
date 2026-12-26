import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  decodableImage,
  exportedFit,
  inPrintColours,
  MAX_EXPORTED_IMAGE_HEIGHT,
  MAX_IMAGE_PIXELS,
  pngOrientation,
  sniffImage,
} from "./image-size.js";
import {
  cmykJpeg,
  EXIF_LENGTH,
  jpegHeader,
  orientationExif,
  PNG_HEADER_END,
  pngChunk,
  pngHeader,
  withOrientation,
  withPngChunks,
  withPngOrientation,
} from "./testing.js";

const sizeOf = (bytes: Uint8Array) => {
  const image = sniffImage(bytes);
  return image && [image.width, image.height];
};

/**
 * `photo`, and how it's read: how many bytes, the furthest,
 * and whether through a view or a copy.
 */
const watched = (photo: Uint8Array) => {
  const read = { count: 0, furthest: 0, views: 0 };
  const bytes = new Proxy(photo, {
    get(target, key) {
      if (typeof key === "string" && /^\d+$/.test(key)) {
        read.count += 1;
        read.furthest = Math.max(read.furthest, Number(key));
      } else if (key !== "length") {
        read.views += 1;
      }
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { bytes, read };
};
/** `count` copies of `segment`, end to end. */
const repeated = (segment: ArrayLike<number>, count: number) => {
  const all = new Uint8Array(segment.length * count);
  for (let index = 0; index < count; index += 1) all.set(segment, index * segment.length);
  return all;
};

describe("sniffImage and decodableImage (S12)", () => {
  it("reads a PNG's and a JPEG's type and size from their first bytes", () => {
    expect(sniffImage(pngHeader(640, 427))).toEqual({
      mimeType: "image/png",
      width: 640,
      height: 427,
    });
    expect(sniffImage(jpegHeader(1600, 1000))).toEqual({
      mimeType: "image/jpeg",
      width: 1600,
      height: 1000,
    });
    // "%PDF-1.7": not an image.
    expect(
      sniffImage(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])),
    ).toBeUndefined();
    expect(sniffImage(pngHeader(0, 10))).toBeUndefined();
    expect(sniffImage(pngHeader(10, 10).subarray(0, 14))).toBeUndefined();
  });

  it("lets an image be decoded only as its own type, at most 50 megapixels", () => {
    expect(decodableImage(pngHeader(10_000, 5_000), "image/png")).toBeDefined();
    expect(MAX_IMAGE_PIXELS).toBe(50_000_000);
    expect(decodableImage(pngHeader(10_000, 5_001), "image/png")).toBeUndefined();
    expect(decodableImage(pngHeader(10, 10), "image/jpeg")).toBeUndefined();
    expect(decodableImage(jpegHeader(30_000, 30_000), "image/jpeg")).toBeUndefined();
  });
});

describe("sniffImage on a photo stored turned (#2597)", () => {
  /** A 1600 × 1000 photo with orientation 6, `changes` written over its bytes by position. */
  const damaged = (changes: Readonly<Record<number, readonly number[]>>) => {
    const bytes = withOrientation(jpegHeader(1600, 1000), 6);
    for (const [at, values] of Object.entries(changes)) bytes.set(values, Number(at));
    return bytes;
  };

  it.each([false, true])(
    "gives the size as shown for all eight orientations (little-endian: %s)",
    (littleEndian) => {
      for (let orientation = 1; orientation <= 8; orientation += 1) {
        const photo = withOrientation(jpegHeader(1600, 1000), orientation, littleEndian);
        expect(sizeOf(photo), `${orientation}`).toEqual(
          orientation >= 5 ? [1000, 1600] : [1600, 1000],
        );
      }
    },
  );

  it("takes the first EXIF, past segments that hold something else", () => {
    // An APP0 (JFIF's) and an APP1 with other data (XMP's) before the photo's EXIF.
    const others = [0xff, 0xe0, 0, 4, 0x4a, 0x46, 0xff, 0xe1, 0, 6, 0x68, 0x74, 0x74, 0x70];
    const turned = withOrientation(withOrientation(jpegHeader(1600, 1000), 1), 6);
    const photo = new Uint8Array([...turned.subarray(0, 2), ...others, ...turned.subarray(2)]);

    expect(sizeOf(photo)).toEqual([1000, 1600]);
  });

  it("finds the EXIF after the frame header too", () => {
    const plain = jpegHeader(1600, 1000);
    const frameEnd = 8 + 2 + 0x11;
    const exif = withOrientation(plain, 6).subarray(2, 2 + EXIF_LENGTH);
    // Its frame header filled out to its length, then the EXIF, then the scan.
    const photo = new Uint8Array(frameEnd + exif.length + 12);
    photo.set(plain.subarray(0, frameEnd));
    photo.set(exif, frameEnd);
    photo.set([0xff, 0xda], frameEnd + exif.length);

    expect(sizeOf(photo)).toEqual([1000, 1600]);
  });

  it("takes the next EXIF when the first gives no orientation", () => {
    const second = withOrientation(jpegHeader(1600, 1000), 6);
    const sizeWithFirst = (orientation: number) => sizeOf(withOrientation(second, orientation));

    expect(sizeWithFirst(0)).toEqual([1000, 1600]);
    // An orientation, though not one there is.
    expect(sizeWithFirst(9)).toEqual([1600, 1000]);
  });

  it("makes no view of a segment, so a file of millions of them is read in one light pass", () => {
    const photo = jpegHeader(1600, 1000);
    for (const [name, segment] of Object.entries({
      "not EXIF": [0xff, 0xe1, 0, 2],
      "an EXIF without an orientation": withOrientation(photo, 0).subarray(2, 2 + EXIF_LENGTH),
    })) {
      const segments = repeated(segment, 1000);
      const { bytes, read } = watched(
        new Uint8Array([...photo.subarray(0, 2), ...segments, ...photo.subarray(2)]),
      );

      expect(sizeOf(bytes), name).toEqual([1600, 1000]);
      expect(read.views, name).toBe(0);
    }
  });

  it("stops soon after the frame header, whatever follows it", () => {
    const frameEnd = 8 + 2 + 0x11;
    const header = new Uint8Array(frameEnd);
    header.set(jpegHeader(1600, 1000).subarray(0, frameEnd));
    for (const [name, segment] of Object.entries({
      "empty segments": [0xff, 0xe1, 0, 2],
      "fill bytes": [0xff],
    })) {
      const { bytes, read } = watched(new Uint8Array([...header, ...repeated(segment, 5000)]));

      expect(sizeOf(bytes), name).toEqual([1600, 1000]);
      expect(read.furthest, name).toBeLessThan(frameEnd + 500);
    }
  });

  it("takes a photo as stored when its EXIF is damaged or says nothing it knows", () => {
    expect(sizeOf(damaged({}))).toEqual([1000, 1600]);
    const asStored: Readonly<Record<string, Uint8Array>> = {
      "orientation 0": withOrientation(jpegHeader(1600, 1000), 0),
      "orientation 9": withOrientation(jpegHeader(1600, 1000), 9),
      "no byte order": damaged({ 12: [0, 0] }),
      "a directory past the segment": damaged({ 16: [0xff, 0xff, 0xff, 0xff] }),
      "another tag, and more entries than it holds": damaged({ 20: [0xff, 0xff, 0x01, 0x0f] }),
      "not TIFF's number, 42": damaged({ 14: [0, 43] }),
    };
    for (const [name, photo] of Object.entries(asStored)) {
      expect(sizeOf(photo), name).toEqual([1600, 1000]);
    }
    // An EXIF segment cut short, its length saying so: after "Exif", and inside its directory.
    for (const length of [8, 12, 20]) {
      const whole = withOrientation(jpegHeader(1600, 1000), 6);
      const cut = new Uint8Array([
        ...whole.subarray(0, 4),
        0,
        length,
        ...whole.subarray(6, 4 + length),
        ...whole.subarray(2 + EXIF_LENGTH),
      ]);
      expect(sizeOf(cut), `${length} bytes`).toEqual([1600, 1000]);
    }
  });

  it("never throws, whatever the bytes", () => {
    const whole = withOrientation(jpegHeader(1600, 1000), 6);
    const bytes = fc.oneof(
      fc.uint8Array({ maxLength: 200 }),
      fc
        .tuple(
          fc.boolean(),
          fc.nat(whole.length),
          fc.array(fc.tuple(fc.integer({ min: 3, max: whole.length - 1 }), fc.nat(255))),
        )
        .map(([littleEndian, length, changes]) => {
          const photo = withOrientation(jpegHeader(1600, 1000), 6, littleEndian);
          for (const [at, value] of changes) photo[at] = value;
          return photo.subarray(0, length);
        }),
    );
    fc.assert(
      fc.property(bytes, (photo) => {
        const image = sniffImage(photo);
        expect(image === undefined || (image.width > 0 && image.height > 0)).toBe(true);
      }),
    );
  });
});

// Each case is as Chromium 156 shows such a PNG, tried in it: the canvas and an exported page's
// visitors see the picture turned as it says, so the size and the export's pixels must agree.
describe("sniffImage and pngOrientation on a PNG stored turned (#2792)", () => {
  /** A 1600 × 1000 PNG, as far as its (empty) image data. */
  const png = new Uint8Array([...pngHeader(1600, 1000), ...pngChunk("IDAT"), ...pngChunk("IEND")]);
  const exif = (orientation: number) => pngChunk("eXIf", orientationExif(orientation));
  /** Orientation 6's EXIF with `changes` written over it by position. */
  const changed = (changes: Readonly<Record<number, readonly number[]>>) => {
    const bytes = orientationExif(6);
    for (const [at, values] of Object.entries(changes)) bytes.set(values, Number(at));
    return pngChunk("eXIf", bytes);
  };
  /** EXIF with an entry for each of `orientations`, in turn. */
  const entries = (...orientations: readonly number[]) => {
    const each = orientations.flatMap((orientation) => [
      ...orientationExif(orientation).subarray(10, 22),
    ]);
    const start = [...orientationExif(1).subarray(0, 8), 0, orientations.length];
    return pngChunk("eXIf", new Uint8Array([...start, ...each, 0, 0, 0, 0]));
  };
  const damagedChecksum = (chunk: Uint8Array) =>
    chunk.map((byte, at) => (at === chunk.length - 1 ? byte ^ 1 : byte));

  it("checks a chunk as PNG does", () => {
    // IEND's checksum, the same in every PNG.
    expect([...pngChunk("IEND").subarray(8)]).toEqual([0xae, 0x42, 0x60, 0x82]);
  });

  it.each([false, true])(
    "gives the size as shown for all eight orientations (little-endian: %s)",
    (littleEndian) => {
      for (let orientation = 1; orientation <= 8; orientation += 1) {
        const photo = withPngOrientation(png, orientation, littleEndian);
        expect(pngOrientation(photo)).toBe(orientation);
        expect(sizeOf(photo), `${orientation}`).toEqual(
          orientation >= 5 ? [1000, 1600] : [1600, 1000],
        );
      }
    },
  );

  it("takes the first EXIF whose checksum is right, whatever it says", () => {
    const sizeWith = (...chunks: readonly Uint8Array[]) => sizeOf(withPngChunks(png, ...chunks));

    expect(sizeWith(exif(6), exif(1))).toEqual([1000, 1600]);
    expect(sizeWith(exif(1), exif(6))).toEqual([1600, 1000]);
    expect(sizeWith(exif(0), exif(6))).toEqual([1600, 1000]);
    expect(sizeWith(pngChunk("eXIf"), exif(6))).toEqual([1600, 1000]);
    expect(sizeWith(damagedChecksum(exif(6)))).toEqual([1600, 1000]);
    expect(sizeWith(damagedChecksum(exif(1)), exif(6))).toEqual([1000, 1600]);
    // Past chunks that hold something else.
    expect(sizeWith(pngChunk("tEXt", new Uint8Array(9)), exif(6))).toEqual([1000, 1600]);
  });

  it("takes no EXIF that follows the image data", () => {
    const data = pngChunk("IDAT");
    const after = new Uint8Array([...pngHeader(1600, 1000), ...data, ...exif(6)]);

    expect(sizeOf(after)).toEqual([1600, 1000]);
  });

  it("takes the first entry that is an orientation there is", () => {
    const sizeWith = (chunk: Uint8Array) => sizeOf(withPngChunks(png, chunk));

    expect(sizeWith(entries(0, 6))).toEqual([1000, 1600]);
    expect(sizeWith(entries(9, 6))).toEqual([1000, 1600]);
    expect(sizeWith(entries(1, 6))).toEqual([1600, 1000]);
    const asStored: Readonly<Record<string, Uint8Array>> = {
      "orientation 0": exif(0),
      "orientation 9": exif(9),
      "a long, not a short": changed({ 12: [0, 4] }),
      "two shorts": changed({ 14: [0, 0, 0, 2] }),
      "no shorts": changed({ 14: [0, 0, 0, 0] }),
      "no byte order": changed({ 0: [0, 0] }),
      "not TIFF's number, 42": changed({ 2: [0, 43] }),
      "a directory past the chunk": changed({ 4: [0xff, 0xff, 0xff, 0xff] }),
      "another tag, and more entries than it holds": changed({ 8: [0xff, 0xff, 0x01, 0x0f] }),
      "a JPEG's EXIF, with its name before it": pngChunk(
        "eXIf",
        new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0, ...orientationExif(6)]),
      ),
      "cut short inside its entry": pngChunk("eXIf", orientationExif(6).subarray(0, 20)),
    };
    for (const [name, chunk] of Object.entries(asStored)) {
      expect(sizeWith(chunk), name).toEqual([1600, 1000]);
    }
  });

  it("gives up after 64 chunks without reaching the image data, making no view of one", () => {
    const filler = (count: number) => repeated(pngChunk("tEXt"), count);
    // The header is the first chunk, and the EXIF the last that's read.
    expect(sizeOf(withPngChunks(png, filler(62), exif(6)))).toEqual([1000, 1600]);
    expect(sizeOf(withPngChunks(png, filler(63), exif(6)))).toEqual([1600, 1000]);

    const { bytes, read } = watched(withPngChunks(png, filler(5000), exif(6)));
    expect(sizeOf(bytes)).toEqual([1600, 1000]);
    expect(read.views).toBe(0);
    expect(read.furthest).toBeLessThan(PNG_HEADER_END + 64 * 12);
  });

  it("checksums no EXIF over 64 KB, nor one that runs past the file", () => {
    const sized = (length: number) => {
      const data = new Uint8Array(length);
      data.set(orientationExif(6));
      return pngChunk("eXIf", data);
    };
    expect(sizeOf(withPngChunks(png, sized(65_536)))).toEqual([1000, 1600]);

    // Its length made to say more than follows it.
    const cut = withPngChunks(png, exif(6)).subarray(0, PNG_HEADER_END + 20);
    for (const [name, photo] of Object.entries({
      "over 64 KB": withPngChunks(png, sized(65_537)),
      "many over 64 KB": withPngChunks(png, repeated(sized(65_537), 60)),
      "past the file": cut,
    })) {
      const { bytes, read } = watched(photo);
      expect(sizeOf(bytes), name).toEqual([1600, 1000]);
      expect(read.views, name).toBe(0);
      expect(read.count, name).toBeLessThan(64 * 20);
    }
  });

  it("checksums one EXIF after another only as far as 64 KB in all", () => {
    const large = damagedChecksum(pngChunk("eXIf", new Uint8Array(60_000)));
    const { bytes, read } = watched(withPngChunks(png, repeated(large, 60)));

    expect(sizeOf(bytes)).toEqual([1600, 1000]);
    expect(read.count).toBeLessThan(70_000);
  });

  it("never throws, whatever the bytes", () => {
    const whole = withPngOrientation(png, 6);
    const bytes = fc
      .tuple(
        fc.nat(whole.length),
        fc.array(fc.tuple(fc.integer({ min: 8, max: whole.length - 1 }), fc.nat(255))),
      )
      .map(([length, changes]) => {
        const photo = whole.slice(0, length);
        for (const [at, value] of changes) if (at < length) photo[at] = value;
        return photo;
      });
    fc.assert(
      fc.property(bytes, (photo) => {
        const orientation = pngOrientation(photo) ?? 1;
        expect(orientation >= 1 && orientation <= 8).toBe(true);
        const image = sniffImage(photo);
        expect(image === undefined || (image.width > 0 && image.height > 0)).toBe(true);
      }),
    );
  });
});

describe("exportedFit (#2851)", () => {
  const size = (width: number, height: number) => ({ width, height });

  it.each([
    ["as tall as a WebP can be", size(640, 16_383)],
    // Exported 1920 × 16,000: its original is over the limit, but no file of it is.
    ["made smaller to be as wide as a page", size(2400, 20_000)],
    ["a line one pixel high", size(1300, 1)],
  ])("lets through an image %s", (_name, image) => {
    expect(exportedFit(image)).toEqual({ tooTall: false });
  });

  it.each([
    [size(640, 16_384), 639],
    [size(640, 20_000), 524],
    [size(2400, 20_800), 1890],
    // Over 16,383 times as tall as it's wide: too tall even one pixel wide.
    [size(1, 20_000), undefined],
  ])("finds %o too tall, and gives the width that fits: %s", (image, width) => {
    expect(exportedFit(image)).toEqual({ tooTall: true, width });
  });

  it("judges the part a crop keeps", () => {
    const image = size(640, 20_000);
    expect(exportedFit(image, { x: 0, y: 0, width: 1, height: 0.5 })).toEqual({ tooTall: false });
    expect(exportedFit(image, { x: 0, y: 0, width: 1, height: 0.9 })).toEqual({
      tooTall: true,
      width: 582,
    });
    // 960 px of 2400 × 20,000 aren't made smaller, so the crop is too tall where the whole isn't.
    expect(exportedFit(size(2400, 20_000), { x: 0, y: 0, width: 0.4, height: 1 }).tooTall).toBe(
      true,
    );
  });

  it("gives a width that fits, whatever the size and crop", () => {
    const fraction = fc.double({ min: 0, max: 0.5, noNaN: true });
    const kept = fc.double({ min: 0.3, max: 0.5, noNaN: true });
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 3000 }),
        fc.integer({ min: MAX_EXPORTED_IMAGE_HEIGHT + 1, max: 200_000 }),
        fc.option(fc.record({ x: fraction, y: fraction, width: kept, height: kept }), {
          nil: undefined,
        }),
        (width, height, crop) => {
          const fit = exportedFit(size(width, height), crop);
          if (!fit.tooTall || fit.width === undefined) return;
          const made = size(fit.width, Math.round((height * fit.width) / width));
          expect(exportedFit(made, crop)).toEqual({ tooTall: false });
        },
      ),
      // The one whose crop rounds to a pixel too many at the first width tried.
      {
        numRuns: 2000,
        examples: [
          [
            1864,
            25_904,
            {
              x: 0.15671295657292428,
              y: 0.3607594274723384,
              width: 0.14772401820390546,
              height: 0.6341677383611285,
            },
          ],
        ],
      },
    );
  });
});

describe("inPrintColours (#2880)", () => {
  /** A JPEG's frame header with `components` colours a pixel. */
  const withColours = (components: number) => {
    const jpeg = new Uint8Array(cmykJpeg(1, 1, [0, 0, 0, 0]));
    const frame = jpeg.findIndex((byte, at) => byte === 0xff && jpeg[at + 1] === 0xc0);
    jpeg[frame + 9] = components;
    return { jpeg, frame };
  };

  it("tells a JPEG of four colours from one of three or of greys, and from anything else", () => {
    expect(inPrintColours(cmykJpeg(2, 1, [255, 0, 0, 0]))).toBe(true);
    expect(inPrintColours(withColours(3).jpeg)).toBe(false);
    expect(inPrintColours(withColours(1).jpeg)).toBe(false);
    expect(inPrintColours(pngHeader(4, 4))).toBe(false);
    expect(inPrintColours(new Uint8Array())).toBe(false);
    // Cut off inside its frame header.
    const { jpeg, frame } = withColours(4);
    expect(inPrintColours(jpeg.subarray(0, frame + 9))).toBe(false);
  });
});
