import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addedImage } from "./added-image.js";
import { looksLikeHeic } from "./heic.js";
import {
  ascii,
  heicHeader,
  heifBox,
  heifBrands,
  heifItems,
  jpegHeader,
  pngHeader,
  webpOf,
  webpPicture,
} from "./testing.js";

// Telling a HEIC from its bytes (#2964): its brands, then its main picture where they don't settle it.

/** The files' boxes one after another. */
const file = (...parts: readonly Uint8Array[]): Uint8Array => heifBox("skip", ...parts).slice(8);

/** `box` claiming to be `size` bytes long. */
const claiming = (box: Uint8Array, size: number): Uint8Array => {
  const changed = box.slice();
  new DataView(changed.buffer).setUint32(0, size);
  return changed;
};

describe("looksLikeHeic (#2964)", () => {
  it.each(["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs"])(
    "takes %s as a HEIC's, main or listed",
    (brand) => {
      expect(looksLikeHeic(heifBrands(brand))).toBe(true);
      expect(looksLikeHeic(heifBrands("mif1", "miaf", brand))).toBe(true);
    },
  );

  it("knows an iPhone's, a grid of HEVC tiles", () => {
    expect(looksLikeHeic(heicHeader())).toBe(true);
  });

  it.each(["mif1", "msf1"])("asks what the main picture is when it only says %s", (brand) => {
    const holding = (types: readonly string[], options?: Parameters<typeof heifItems>[1]) =>
      looksLikeHeic(file(heifBrands(brand), heifItems(types, options)));

    expect(holding(["hvc1"])).toBe(true);
    expect(holding(["hev1"])).toBe(true);
    expect(holding(["hvc1"], { wide: true })).toBe(true);
    expect(holding(["av01"])).toBe(false);
    expect(holding(["jpeg"])).toBe(false);
    // The main one, not the first: a JPEG with an HEVC thumbnail, and the other way round.
    expect(holding(["hvc1", "jpeg"], { main: 2 })).toBe(false);
    expect(holding(["jpeg", "hvc1"], { main: 2, wide: true })).toBe(true);
    // Made of tiles, they say.
    expect(holding(["grid", "hvc1", "hvc1"])).toBe(true);
    expect(holding(["grid", "av01", "av01"])).toBe(false);
    expect(holding(["grid", "hvc1", "av01"])).toBe(false);
    expect(holding(["grid", "jpeg"])).toBe(false);
    // No such picture, or nothing to read it from.
    expect(holding(["hvc1"], { main: 9 })).toBe(false);
    expect(looksLikeHeic(heifBrands(brand))).toBe(false);
  });

  it("leaves an AVIF alone, whatever else it lists", () => {
    for (const main of ["avif", "avis"]) {
      expect(looksLikeHeic(file(heifBrands(main, "mif1", "heic"), heifItems(["hvc1"])))).toBe(
        false,
      );
    }
    // One that calls itself a HEIC and holds an AV1 picture.
    expect(looksLikeHeic(file(heifBrands("mif1", "heic"), heifItems(["av01"])))).toBe(false);
    expect(looksLikeHeic(file(heifBrands("mif1", "heic"), heifItems(["grid", "av01"])))).toBe(
      false,
    );
  });

  it("leaves a phone's video, the pictures Media takes and other files alone", () => {
    for (const other of [
      heifBrands("qt  ", "qt  "),
      heifBrands("mp42", "isom", "hvc1"),
      jpegHeader(80, 60),
      pngHeader(80, 60),
      webpOf(webpPicture(80, 60)),
      ascii("heic, mif1 and ftyp are only words here"),
      heifItems(["hvc1"]),
      new Uint8Array(),
    ]) {
      expect(looksLikeHeic(other)).toBe(false);
    }
  });

  it("reads the start of a file whose first box is longer than what was read", () => {
    const brands = Array.from({ length: 30 }, () => "miaf");
    // 128 bytes and more: only the first 64 are given, and its size says there are others.
    const listed = heifBrands("mif1", "heic", ...brands);
    expect(listed.length).toBeGreaterThan(64);
    expect(looksLikeHeic(listed.slice(0, 64))).toBe(true);
    // Past what was read, a brand isn't seen, and nothing outside the bytes is.
    expect(looksLikeHeic(heifBrands("mif1", ...brands, "heic").slice(0, 64))).toBe(false);
  });

  it("stops at the first box's own size: what follows it isn't its brands", () => {
    const more = heifBox("free", ascii("heicheic"));
    expect(looksLikeHeic(file(heifBrands("mif1", "miaf"), more))).toBe(false);
    // The same bytes in the box are.
    expect(looksLikeHeic(claiming(file(heifBrands("mif1", "miaf"), more), 36))).toBe(true);
  });

  it("takes a box to the file's end, and one with a long size", () => {
    expect(looksLikeHeic(claiming(heifBrands("heic"), 0))).toBe(true);
    const long = file(
      heifBox("ftyp", new Uint8Array([0, 0, 0, 0, 0, 0, 0, 24])),
      heifBrands("heic").slice(8),
    );
    expect(looksLikeHeic(claiming(long, 1))).toBe(true);
  });

  it("gives the answer the brands give when a box is damaged", () => {
    const meta = heifItems(["hvc1"]);
    for (const size of [1, 2, 7, 9, 0xffff_ffff]) {
      expect(looksLikeHeic(file(heifBrands("heic"), claiming(meta, size)))).toBe(true);
      expect(looksLikeHeic(claiming(heifBrands("mp42"), size))).toBe(false);
    }
    // One that says it's longer than the file is read as far as the file goes.
    expect(looksLikeHeic(file(heifBrands("mif1"), claiming(meta, 0xffff_ffff)))).toBe(true);
    // One too small to be a box ends the look.
    expect(looksLikeHeic(file(heifBrands("mif1"), new Uint8Array([0, 0, 0, 4]), meta))).toBe(false);
    // One can't reach past the box it's in: here the HEVC picture is outside `meta`.
    const items = heifItems(["jpeg", "hvc1"], { main: 2 });
    expect(looksLikeHeic(file(heifBrands("mif1"), items))).toBe(true);
    expect(looksLikeHeic(file(heifBrands("mif1"), claiming(items, items.length - 20)))).toBe(false);
  });

  it("knows it cut short anywhere once its main brand is there", () => {
    const whole = heicHeader();
    for (let length = 0; length <= whole.length; length += 1) {
      expect(looksLikeHeic(whole.slice(0, length)), `${length} bytes`).toBe(length >= 12);
    }
  });

  it("looks at 64 brands, 64 boxes and 4,096 pictures, and no further", () => {
    const many = (length: number, one: string) => Array.from({ length }, () => one);
    expect(looksLikeHeic(heifBrands("mif1", ...many(63, "miaf"), "heic"))).toBe(true);
    expect(looksLikeHeic(heifBrands("mif1", ...many(64, "miaf"), "heic"))).toBe(false);

    const free = heifBox("free");
    const after = (count: number) =>
      file(heifBrands("mif1"), ...Array.from({ length: count }, () => free), heifItems(["hvc1"]));
    expect(looksLikeHeic(after(62))).toBe(true);
    expect(looksLikeHeic(after(63))).toBe(false);

    const main = (id: number) =>
      file(heifBrands("mif1"), heifItems([...many(id - 1, "jpeg"), "hvc1"], { main: id }));
    expect(looksLikeHeic(main(4096))).toBe(true);
    expect(looksLikeHeic(main(4097))).toBe(false);
  });

  it("answers for any bytes, without an error", () => {
    const start = file(heifBrands("mif1"), heifItems(["grid", "hvc1"]));
    fc.assert(
      fc.property(
        fc.uint8Array({ maxLength: 200 }),
        fc.array(fc.tuple(fc.nat(start.length - 1), fc.nat(255)), { maxLength: 8 }),
        (bytes, changes) => {
          const damaged = start.slice();
          for (const [at, value] of changes) damaged[at] = value;
          expect(looksLikeHeic(file(damaged, bytes))).toBeTypeOf("boolean");
          expect(looksLikeHeic(file(heifBrands("mif1"), bytes))).toBeTypeOf("boolean");
        },
      ),
    );
  });
});

describe("addedImage, a HEIC (#2964)", () => {
  it("refuses it as one, and knows nothing of a video or an AVIF", () => {
    expect(addedImage(heicHeader())).toEqual({ status: "refused", reason: "heic" });
    expect(addedImage(heifBrands("qt  "))).toBeUndefined();
    expect(addedImage(heifBrands("avif", "mif1"))).toBeUndefined();
  });
});
