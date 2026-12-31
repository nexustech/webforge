import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import decodeJpeg from "@jsquash/jpeg/decode.js";
import decodePng from "@jsquash/png/decode.js";
import encodePng from "@jsquash/png/encode.js";
import resize from "@jsquash/resize";
import decodeWebp, { init as initWebpDecode } from "@jsquash/webp/decode.js";
import encodeWebp from "@jsquash/webp/encode.js";
import { type MediaItem, sniffImage } from "@webforge/model";
import {
  EXIF_LENGTH,
  pngHeader,
  withOrientation,
  withPngOrientation,
} from "@webforge/model/testing";
import type { ResolvedImage } from "@webforge/site-components";
import { sha256 } from "@webforge/storage/hash";
import { blackPng, heroPhoto } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { cornerPhoto, cornerPng, cornersOf, decoded, SHOWN } from "./corner-photo.test-helper.js";
import {
  decodeOriginal,
  ImageTooTallError,
  imageAt,
  makeThumbnail,
  pictureImage,
  plannedImage,
  processImage,
  UndecodableImageError,
  windowWideFiles,
  windowWideUrl,
} from "./images.js";
import { memoryCache } from "./memory-cache.test-helper.js";
import { loadNodeResources } from "./node-resources.js";
import type { CodecModules, ImageCache } from "./resources.js";

// Timeouts (#1052): these tests load the pipeline's Node resources (Tailwind, the image codecs, the
// fonts) and build sites with them, which takes seconds alone and several times that on a busy
// machine. Each sets its own timeout, scaled to the run (ADR 0014).

// The real ones, but for a test that stands in for them.
vi.mock("@jsquash/resize", async (original) => {
  const real = await original<typeof import("@jsquash/resize")>();
  return { ...real, default: vi.fn(real.default) };
});
vi.mock("@jsquash/webp/encode.js", async (original) => {
  const real = await original<typeof import("@jsquash/webp/encode.js")>();
  return { ...real, default: vi.fn(real.default) };
});

// They record every picture they're given, which nothing reads after a test: tens of megabytes each.
afterEach(() => {
  vi.clearAllMocks();
});

let codecs: CodecModules;

/** Processes `item` from its own bytes, read through `read` (counted by the caller), with `cache`. */
async function process(
  item: MediaItem & { readonly data: Uint8Array },
  cache?: ImageCache,
  read: () => Promise<Uint8Array | undefined> = async () => item.data,
) {
  const result = await processImage(item, { hash: sha256(item.data), read }, codecs, { cache });
  if (result === undefined) throw new Error("The image wasn't processed");
  return result;
}

beforeAll(async () => {
  codecs = (await loadNodeResources()).codecs;
  // Initialise the codecs (and the ImageData stand-in) before building test images.
  await process({ id: "x", name: "x", mimeType: "image/jpeg", data: heroPhoto() });
}, scaledTestTimeout(60_000));

async function png(width: number, height: number, alpha: number): Promise<Uint8Array> {
  const data = new Uint8ClampedArray(width * height * 4).fill(200);
  for (let i = 3; i < data.length; i += 4) data[i] = alpha;
  return new Uint8Array(await encodePng(new ImageData(data, width, height)));
}

describe("processImage", () => {
  it(
    "makes WebP and JPEG files at each width up to the original's",
    async () => {
      const result = await process({
        id: "a",
        name: "hero",
        mimeType: "image/jpeg",
        data: heroPhoto(),
      });

      expect(result.files.map((file) => file.path)).toEqual([
        "hero-640.webp",
        "hero-640.jpg",
        "hero-1280.webp",
        "hero-1280.jpg",
        "hero-1600.webp",
        "hero-1600.jpg",
      ]);
      expect(result.image).toEqual({
        sources: [
          {
            type: "image/webp",
            srcset:
              "assets/img/hero-640.webp 640w, assets/img/hero-1280.webp 1280w, assets/img/hero-1600.webp 1600w",
          },
        ],
        src: "assets/img/hero-1600.jpg",
        fallback: {
          type: "image/jpeg",
          srcset:
            "assets/img/hero-640.jpg 640w, assets/img/hero-1280.jpg 1280w, assets/img/hero-1600.jpg 1600w",
        },
        width: 1600,
        height: 1000,
        alt: "",
      });
    },
    scaledTestTimeout(60_000),
  );

  it("never upscales a small image", async () => {
    const result = await process({
      id: "a",
      name: "logo",
      mimeType: "image/png",
      data: await png(300, 100, 255),
    });

    expect(result.files.map((file) => file.path)).toEqual(["logo-300.webp", "logo-300.jpg"]);
    expect([result.image.width, result.image.height]).toEqual([300, 100]);
  });

  it("keeps PNG as the fallback for images with transparency", async () => {
    const result = await process({
      id: "a",
      name: "badge",
      mimeType: "image/png",
      data: await png(64, 64, 128),
    });

    expect(result.files.map((file) => file.path)).toEqual(["badge-64.webp", "badge-64.png"]);
    expect(result.image.fallback.type).toBe("image/png");
    // PNG signature: 89 50 4E 47.
    expect([...(result.files[1]?.data.slice(0, 4) ?? [])]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});

describe("processImage with a cache (R15)", () => {
  const hero = (): MediaItem & { readonly data: Uint8Array } => ({
    id: "a",
    name: "hero",
    mimeType: "image/jpeg",
    data: heroPhoto(),
  });

  it(
    "takes an image encoded before from the cache, reading and encoding nothing",
    async () => {
      const { cache, entries } = memoryCache();
      const first = await process(hero(), cache);
      const kept = entries.size;

      const read = vi.fn(async () => undefined);
      const second = await process({ ...hero(), name: "photo" }, cache, read);

      expect(read).not.toHaveBeenCalled();
      expect(entries.size).toBe(kept);
      // The same bytes, under the name the item has now.
      expect(second.files.map((file) => file.path)).toEqual(
        first.files.map((file) => file.path.replace("hero", "photo")),
      );
      expect(second.files.map((file) => file.data)).toEqual(first.files.map((file) => file.data));
      expect(second.image).toMatchObject({ width: first.image.width, height: first.image.height });
    },
    scaledTestTimeout(60_000),
  );

  it(
    "encodes the image again for another crop, or when a file has gone from the cache",
    async () => {
      const { cache, entries } = memoryCache();
      await process(hero(), cache);

      const read = vi.fn(async () => heroPhoto());
      const cropped = await process(
        { ...hero(), crop: { x: 0, y: 0, width: 0.5, height: 1 } },
        cache,
        read,
      );
      expect(read).toHaveBeenCalledTimes(1);
      expect(cropped.image.width).toBe(800);

      const webp = [...entries.keys()].find((key) => key.endsWith("/whole/640.webp"));
      if (webp !== undefined) entries.delete(webp);
      await process(hero(), cache, read);
      expect(read).toHaveBeenCalledTimes(2);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "treats a damaged plan in the cache as nothing there",
    async () => {
      const { cache, entries } = memoryCache();
      await process(hero(), cache);
      const plan = [...entries.keys()].find((key) => key.endsWith("/whole/plan"));
      if (plan !== undefined) entries.set(plan, new TextEncoder().encode("{not json"));

      const read = vi.fn(async () => heroPhoto());
      await process(hero(), cache, read);

      expect(read).toHaveBeenCalledTimes(1);
    },
    scaledTestTimeout(60_000),
  );

  it("gives nothing for an original that can't be read", async () => {
    const item = hero();
    await expect(
      processImage(item, { hash: sha256(item.data), read: async () => undefined }, codecs),
    ).resolves.toBeUndefined();
  });
});

describe("processImage with alt text, focal point and crop", () => {
  it(
    "cuts the crop before resizing and moves the focal point into the cut image",
    async () => {
      const result = await process({
        id: "a",
        name: "hero",
        mimeType: "image/jpeg",
        data: heroPhoto(),
        alt: "Green hills",
        focal: { x: 0.3, y: 0.5 },
        crop: { x: 0.1875, y: 0, width: 0.625, height: 1 },
      });

      // 1600 × 1000 cut to its centre 1000 × 1000: exported at 640 and 1000 wide.
      expect(result.files.map((file) => file.path)).toEqual([
        "hero-640.webp",
        "hero-640.jpg",
        "hero-1000.webp",
        "hero-1000.jpg",
      ]);
      expect(result.image).toMatchObject({
        width: 1000,
        height: 1000,
        alt: "Green hills",
        // 0.3 of the original is (0.3 - 0.1875) / 0.625 = 18% of the cut image.
        objectPosition: "18% 50%",
      });
      // Encoding the photo takes seconds on a busy machine, as in the tests above.
    },
    scaledTestTimeout(60_000),
  );

  it(
    "has empty alt text and no position without them",
    async () => {
      const result = await process({
        id: "a",
        name: "hero",
        mimeType: "image/jpeg",
        data: heroPhoto(),
      });

      expect(result.image.alt).toBe("");
      expect(result.image).not.toHaveProperty("objectPosition");
    },
    scaledTestTimeout(60_000),
  );
});

describe("imageAt", () => {
  const image: ResolvedImage = {
    sources: [
      { type: "image/webp", srcset: "assets/img/a-640.webp 640w, assets/img/a-1280.webp 1280w" },
    ],
    src: "assets/img/a-1280.jpg",
    fallback: { type: "image/jpeg", srcset: "assets/img/a-640.jpg 640w" },
    width: 1280,
    height: 720,
    alt: "",
  };

  it("keeps URLs for pages at the site root", () => {
    expect(imageAt(image, "")).toBe(image);
  });

  it("adds ../ per folder level to every URL", () => {
    const moved = imageAt(image, "../../");

    expect(moved.src).toBe("../../assets/img/a-1280.jpg");
    expect(moved.sources[0]?.srcset).toBe(
      "../../assets/img/a-640.webp 640w, ../../assets/img/a-1280.webp 1280w",
    );
    expect(moved.fallback.srcset).toBe("../../assets/img/a-640.jpg 640w");
  });

  it("roots every URL at the web address, for the 'Page not found' page (F-ED-20)", () => {
    const moved = imageAt(image, "https://rosas.example/");

    expect(moved.src).toBe("https://rosas.example/assets/img/a-1280.jpg");
    expect(moved.fallback.srcset).toBe("https://rosas.example/assets/img/a-640.jpg 640w");
  });
});

describe("an image shown across the window (#2812)", () => {
  // Low, so its files are quick to make.
  const banner = (width: number, height = 200) => ({
    id: "a",
    name: "banner",
    mimeType: "image/png" as const,
    data: blackPng(width, height),
  });
  const widthsOf = (srcset: string | undefined) => srcset?.match(/\d+(?=w)/g)?.map(Number);

  it.each([
    [3000, 2560],
    [2400, 2400],
    [1921, 1921],
  ])("%i px wide: offers one file more, %i px, only there", async (width, widest) => {
    const { files, image } = await process(banner(width));

    // As every other picture has it, down to its size and the file its links open.
    expect(widthsOf(image.sources[0]?.srcset)).toEqual([640, 1280, 1920]);
    expect(widthsOf(image.fallback.srcset)).toEqual([640, 1280, 1920]);
    expect([image.src, image.width]).toEqual(["assets/img/banner-1920.jpg", 1920]);
    expect(widthsOf(image.windowWide?.sources[0]?.srcset)).toEqual([640, 1280, 1920, widest]);
    expect(widthsOf(image.windowWide?.fallback.srcset)).toEqual([640, 1280, 1920, widest]);
    expect(windowWideUrl(image)).toBe(`assets/img/banner-${widest}.jpg`);
    // Not made yet: no page may need it.
    expect(files.map(({ path }) => path)).not.toContain(`banner-${widest}.jpg`);
  });

  it.each([1920, 1200])("%i px wide: has every pixel already, so nothing more", async (width) => {
    const item = banner(width);
    const { image } = await process(item);

    expect(image).not.toHaveProperty("windowWide");
    expect(windowWideUrl(image)).toBeUndefined();
    const original = { hash: sha256(item.data), read: async () => item.data };
    expect(await windowWideFiles(item, original, codecs)).toEqual([]);
  });

  it("makes that file cut to the crop, the way up it's shown, and keeps it", async () => {
    const { cache, entries } = memoryCache();
    // Stored on its side: 3000 × 200 as it's shown, its left 2800 px kept.
    const data = withPngOrientation(blackPng(200, 3000), 6);
    const item = { ...banner(1), data, crop: { x: 0, y: 0, width: 2800 / 3000, height: 1 } };
    const { image } = await process(item, cache);
    const read = vi.fn(async () => data);
    const original = { hash: sha256(data), read };

    const made = await windowWideFiles(item, original, codecs, cache);

    expect(made?.map(({ path }) => path)).toEqual(["banner-2560.webp", "banner-2560.jpg"]);
    expect(windowWideUrl(image)).toBe("assets/img/banner-2560.jpg");
    const jpeg = await decoded(made?.[1]?.data ?? new Uint8Array(), decodeJpeg);
    expect([jpeg.width, jpeg.height]).toEqual([2560, Math.round((200 * 2560) / 2800)]);
    expect(read).toHaveBeenCalledTimes(1);

    const kept = entries.size;
    expect(await windowWideFiles(item, original, codecs, cache)).toEqual(made);
    expect(read).toHaveBeenCalledTimes(1);
    expect(entries.size).toBe(kept);
  });

  it("gives nothing once the original can't be read", async () => {
    const { cache } = memoryCache();
    const item = banner(3000);
    await process(item, cache);
    const gone = { hash: sha256(item.data), read: async () => undefined };

    expect(await windowWideFiles(item, gone, codecs, cache)).toBeUndefined();
  });

  it("is in the CSS tab's plan as in the export, and never in a picture's one file", async () => {
    const item = {
      ...banner(3000),
      mimeType: "image/jpeg" as const,
      data: await cornerPhoto(3000, 200),
    };
    const size = sniffImage(item.data);
    if (size === undefined) throw new Error("no size");
    const { image } = await process(item);

    expect(image.windowWide).toBeDefined();
    expect(plannedImage(item, size)).toEqual(image);
    const original = { hash: sha256(item.data), read: async () => item.data };
    const picture = await pictureImage(item, original, codecs);
    expect(picture?.files).toHaveLength(1);
    expect(picture?.image).not.toHaveProperty("windowWide");
  });

  it("is moved with the rest of the picture's addresses, for a page in a folder", async () => {
    const { image } = await process(banner(3000));

    const moved = imageAt(image, "../");

    const addresses = [moved.windowWide?.fallback, ...(moved.windowWide?.sources ?? [])].flatMap(
      (source) => source?.srcset.split(", ") ?? [],
    );
    expect(addresses).toHaveLength(8);
    for (const address of addresses) expect(address).toMatch(/^\.\.\/assets\/img\/banner-/);
  });
});

describe("an image too tall for a WebP (#2851)", () => {
  // Narrow, so its files are quick to make.
  const strip = (width: number, height: number) => ({
    id: "a",
    name: "strip",
    mimeType: "image/png" as const,
    data: blackPng(width, height),
  });
  const originalOf = (data: Uint8Array) => ({ hash: sha256(data), read: async () => data });

  beforeAll(readyWebp);

  it("is exported at 16,383 px high, and refused at 16,384", async () => {
    const fits = await process(strip(8, 16_383));
    expect(fits.files.map(({ path }) => path)).toEqual(["strip-8.webp", "strip-8.jpg"]);
    expect(fits.image.height).toBe(16_383);

    await expect(process(strip(8, 16_384))).rejects.toThrow(ImageTooTallError);
  });

  it("is refused from its header alone, before anything is decoded", async () => {
    // Nothing after its header: decoding it would say the file is damaged.
    const data = pngHeader(640, 20_000, 29);

    await expect(process({ ...strip(1, 1), data })).rejects.toThrow(ImageTooTallError);
  });

  it("is judged by the way up it's shown", async () => {
    const lying = withPngOrientation(blackPng(16_384, 8), 6);
    const standing = withPngOrientation(blackPng(8, 16_384), 6);

    await expect(process({ ...strip(1, 1), data: lying })).rejects.toThrow(ImageTooTallError);
    expect((await process({ ...strip(1, 1), data: standing })).image.width).toBe(1920);
  });

  it("is judged by the part its crop keeps", async () => {
    const kept = (height: number) => ({
      ...strip(8, 20_000),
      crop: { x: 0, y: 0, width: 1, height },
    });

    expect((await process(kept(0.5))).image.height).toBe(10_000);
    await expect(process(kept(0.9))).rejects.toThrow(ImageTooTallError);
  });

  it(
    "goes without its file for across the window when only that would be too tall",
    async () => {
      const item = {
        ...strip(1, 1),
        mimeType: "image/jpeg" as const,
        data: await cornerPhoto(1930, 16_390),
      };
      // Resizing and encoding 31 million pixels three times took most of a minute. Which sizes are
      // asked for is what's tested here; the real encoder is given the tallest it takes in the first
      // test above.
      const asked: number[][] = [];
      vi.mocked(resize).mockImplementation(async (_image, { width, height }) => {
        asked.push([width, height]);
        return new ImageData(new Uint8ClampedArray(4), 1, 1);
      });
      vi.mocked(encodeWebp).mockResolvedValue(new ArrayBuffer(1));
      onTestFinished(() => {
        vi.mocked(resize).mockReset();
        vi.mocked(encodeWebp).mockReset();
      });
      const { files, image } = await process(item);

      // 1920 px wide it's 16,305 high.
      expect(image.height).toBe(16_305);
      expect(files.map(({ path }) => path)).toContain("strip-1920.webp");
      expect(asked.at(-1)).toEqual([1920, 16_305]);
      expect(image).not.toHaveProperty("windowWide");
      expect(await windowWideFiles(item, originalOf(item.data), codecs)).toEqual([]);
      expect(plannedImage(item, { width: 1930, height: 16_390 })).toEqual(image);
    },
    scaledTestTimeout(120_000),
  );

  it.each([
    ["at its usual width", 640, 20_000, [320, 10_000]],
    ["narrower, when that would be too tall", 400, 40_000, [163, 16_300]],
    ["squashed, when it's too thin to fit at any width", 1, 70_000, [1, 16_383]],
  ])("has a thumbnail in Media all the same, %s", async (_how, width, height, size) => {
    const thumbnail = await makeThumbnail(blackPng(width, height), "image/png", codecs);
    const image = await decoded(thumbnail, decodeWebp);

    expect([image.width, image.height]).toEqual(size);
  });
});

describe("a line one pixel high (#2851)", () => {
  it("is exported at every width, never 0 px high", async () => {
    const item = { id: "a", name: "line", mimeType: "image/png" as const, data: blackPng(1300, 1) };
    const { files, image } = await process(item);

    expect(files.map(({ path }) => path)).toEqual([
      "line-640.webp",
      "line-640.jpg",
      "line-1280.webp",
      "line-1280.jpg",
      "line-1300.webp",
      "line-1300.jpg",
    ]);
    const smallest = await decoded(files[1]?.data, decodeJpeg);
    expect([smallest.width, smallest.height]).toEqual([640, 1]);
    expect(plannedImage(item, { width: 1300, height: 1 }).height).toBe(image.height);
  });
});

describe("a damaged image whose header is fine (#2851)", () => {
  /** `bytes` cut to the first `part` of them. */
  const cut = (bytes: Uint8Array, part: number) => bytes.slice(0, Math.floor(bytes.length * part));
  /** A JPEG whose first Huffman table counts more codes than there can be. */
  const badTables = (jpeg: Uint8Array) => {
    const bytes = jpeg.slice();
    const at = bytes.findIndex((byte, index) => byte === 0xff && bytes[index + 1] === 0xc4);
    bytes.fill(0xff, at + 5, at + 21);
    return bytes;
  };

  it.each(["image/png", "image/jpeg"] as const)(
    "is said to be, and the next image is decoded as ever (%s)",
    async (mimeType) => {
      const good = mimeType === "image/png" ? await cornerPng(96, 64) : await cornerPhoto(96, 64);
      const damaged = mimeType === "image/png" ? cut(good, 0.5) : badTables(good);
      expect(sniffImage(damaged)).toMatchObject({ width: 96, height: 64 });
      const before = await decodeOriginal(good, mimeType);

      // More than once: whatever a failure leaves behind would add up.
      for (let time = 0; time < 5; time += 1) {
        await expect(decodeOriginal(damaged, mimeType)).rejects.toThrow(UndecodableImageError);
        const after = await decodeOriginal(good, mimeType);
        expect(Buffer.from(after.data).equals(Buffer.from(before.data))).toBe(true);
      }
    },
  );

  it("is still exported when it's a JPEG cut short, as browsers show what there is of it", async () => {
    const data = cut(heroPhoto(), 0.6);

    const { image } = await process({ id: "a", name: "hero", mimeType: "image/jpeg", data });

    expect([image.width, image.height]).toEqual([1600, 1000]);
  });
});

describe("makeThumbnail", () => {
  it("makes a 320 px wide WebP preview of a larger image", async () => {
    const thumbnail = await makeThumbnail(heroPhoto(), "image/jpeg", codecs);

    expect(String.fromCharCode(...thumbnail.subarray(8, 12))).toBe("WEBP");
    // VP8 frame size: the original's 1600 × 1000, scaled to 320 wide.
    const view = new DataView(thumbnail.buffer, thumbnail.byteOffset);
    expect(view.getUint16(26, true) & 0x3fff).toBe(320);
    expect(view.getUint16(28, true) & 0x3fff).toBe(200);
  });

  it("keeps a narrower image's size", async () => {
    const thumbnail = await makeThumbnail(await png(40, 10, 128), "image/png", codecs);

    expect(String.fromCharCode(...thumbnail.subarray(0, 4))).toBe("RIFF");
    expect(thumbnail.byteLength).toBeGreaterThan(0);
  });
});

async function readyWebp(): Promise<void> {
  const wasm = createRequire(import.meta.url).resolve("@jsquash/webp/codec/dec/webp_dec.wasm");
  await initWebpDecode(await WebAssembly.compile(readFileSync(wasm)));
}

describe("a photo stored turned, as a phone's is (#2597)", () => {
  /** A 96 × 64 photo of four colours, shown at `orientation`. */
  const turned = async (orientation: number) =>
    withOrientation(await cornerPhoto(96, 64), orientation);

  beforeAll(readyWebp);

  it("is decoded the way up it's shown, at the size Media reads, for all eight", async () => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const photo = await turned(orientation);
      const image = await decodeOriginal(photo, "image/jpeg");

      expect(cornersOf(image), `${orientation}`).toEqual(SHOWN[orientation]);
      expect([image.width, image.height], `${orientation}`).toEqual(
        orientation >= 5 ? [64, 96] : [96, 64],
      );
      // The size comes from our reader of the EXIF and the pixels from jSquash's: they must agree.
      expect(sniffImage(photo), `${orientation}`).toMatchObject({
        width: image.width,
        height: image.height,
      });
    }
  });

  it("is sized as it's decoded, however its EXIF is damaged", async () => {
    // Each byte of the EXIF segment after its length, changed: the two readers still agree.
    const photo = await turned(6);
    for (let at = 6; at < 2 + EXIF_LENGTH; at += 1) {
      for (const value of [0, 1, 8, 0x4d, 0xff]) {
        const damaged = photo.slice();
        damaged[at] = value;
        const { width, height } = await decodeOriginal(damaged, "image/jpeg");
        expect(sniffImage(damaged), `byte ${at} as ${value}`).toMatchObject({ width, height });
      }
    }
  });

  it("is sized as it's decoded, whatever the first of its two EXIF segments says", async () => {
    // By position in the first: the byte order, TIFF's 42, where the directory is, how many entries
    // it has, its tag, and its orientation.
    const firsts: Readonly<Record<string, readonly [at: number, values: readonly number[]]>> = {
      "no byte order": [12, [0, 0]],
      "not TIFF's number, 42": [14, [0, 43]],
      "a directory past the segment": [16, [0xff, 0xff, 0xff, 0xff]],
      "no entries": [20, [0, 0]],
      "another tag": [22, [0x01, 0x0f]],
      "more entries than it holds, none its own": [20, [0, 9, 0x01, 0x0f]],
      "orientation 0": [30, [0, 0]],
      "orientation 1": [30, [0, 1]],
      "orientation 9": [30, [0, 9]],
    };
    const twice = withOrientation(await turned(6), 6);
    const photos = Object.entries(firsts).map(([name, [at, values]]) => {
      const photo = twice.slice();
      photo.set(values, at);
      return [name, photo] as const;
    });
    // Cut short, its length saying so: after "Exif", and inside its directory.
    for (const length of [8, 12, 20]) {
      const cut = new Uint8Array([
        ...twice.subarray(0, 4),
        0,
        length,
        ...twice.subarray(6, 4 + length),
        ...twice.subarray(2 + EXIF_LENGTH),
      ]);
      photos.push([`cut to ${length} bytes`, cut]);
    }
    for (const [name, photo] of photos) {
      const { width, height } = await decodeOriginal(photo, "image/jpeg");
      expect(sniffImage(photo), name).toMatchObject({ width, height });
    }
  });

  it.each([6, 8])(
    "is exported upright, whole and cropped (orientation %i)",
    async (orientation) => {
      const item = {
        id: "a",
        name: "shop",
        mimeType: "image/jpeg",
        data: await turned(orientation),
      } as const;
      const shown = SHOWN[orientation] ?? [];

      const whole = await process(item);
      expect(whole.files.map((file) => file.path)).toEqual(["shop-64.webp", "shop-64.jpg"]);
      expect([whole.image.width, whole.image.height]).toEqual([64, 96]);
      for (const [index, decode] of [decodeWebp, decodeJpeg].entries()) {
        const image = await decoded(whole.files[index]?.data, decode);
        expect(cornersOf(image)).toEqual(shown);
      }

      // The top half, as the person saw it when they cut it.
      const cropped = await process({ ...item, crop: { x: 0, y: 0, width: 1, height: 0.5 } });
      expect([cropped.image.width, cropped.image.height]).toEqual([64, 48]);
      const top = await decoded(cropped.files[0]?.data, decodeWebp);
      expect(cornersOf(top)).toEqual([shown[0], shown[1], shown[0], shown[1]]);
    },
  );

  it("is upright in Media's thumbnail", async () => {
    for (const orientation of [6, 8]) {
      const thumbnail = await makeThumbnail(await turned(orientation), "image/jpeg", codecs);
      const image = await decoded(thumbnail, decodeWebp);

      expect([image.width, image.height]).toEqual([64, 96]);
      expect(cornersOf(image)).toEqual(SHOWN[orientation]);
    }
  });

  it("is the size the CSS tab plans for it, from its size in Media", async () => {
    const data = await turned(6);
    const item = { id: "a", name: "shop", mimeType: "image/jpeg", data } as const;
    const size = sniffImage(data);
    if (size === undefined) throw new Error("no size");

    expect(plannedImage(item, size)).toEqual((await process(item)).image);
  });

  it("leaves an upright photo's files byte for byte as they were", async () => {
    const photo = heroPhoto();
    // As it was decoded before a photo was ever turned.
    const before = await decoded(photo, decodeJpeg);
    const now = await decodeOriginal(photo, "image/jpeg");
    expect([now.width, now.height]).toEqual([before.width, before.height]);
    expect(Buffer.from(now.data.buffer).equals(Buffer.from(before.data.buffer))).toBe(true);

    const item = { id: "a", name: "shop", mimeType: "image/jpeg" } as const;
    const plain = await process({ ...item, data: await cornerPhoto(96, 64) });
    const upright = await process({ ...item, data: await turned(1) });
    expect(upright.files).toEqual(plain.files);
  });
});

describe("a PNG stored turned (#2792)", () => {
  /** A 96 × 64 PNG of four colours, see-through, shown at `orientation`. */
  const turned = async (orientation: number) =>
    withPngOrientation(await cornerPng(96, 64, 128), orientation);
  const item = { id: "a", name: "shop", mimeType: "image/png" } as const;

  beforeAll(readyWebp);

  it("is decoded the way up it's shown, at the size Media reads, for all eight", async () => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const photo = await turned(orientation);
      const image = await decodeOriginal(photo, "image/png");

      expect(cornersOf(image), `${orientation}`).toEqual(SHOWN[orientation]);
      expect([image.width, image.height], `${orientation}`).toEqual(
        orientation >= 5 ? [64, 96] : [96, 64],
      );
      expect(sniffImage(photo), `${orientation}`).toMatchObject({
        width: image.width,
        height: image.height,
      });
    }
  });

  it("is exported upright, whole and cropped, with no orientation for a browser to turn it by again", async () => {
    const data = await turned(6);
    const shown = SHOWN[6] ?? [];
    const whole = await process({ ...item, data });
    // The top half, as the person saw it when they cut it.
    const cropped = await process({
      ...item,
      data,
      crop: { x: 0, y: 0, width: 1, height: 0.5 },
    });

    expect(whole.files.map((file) => file.path)).toEqual(["shop-64.webp", "shop-64.png"]);
    expect([whole.image.width, whole.image.height]).toEqual([64, 96]);
    expect([cropped.image.width, cropped.image.height]).toEqual([64, 48]);
    for (const [index, decode] of [decodeWebp, decodePng].entries()) {
      expect(cornersOf(await decoded(whole.files[index]?.data, decode))).toEqual(shown);
      const top = await decoded(cropped.files[index]?.data, decode);
      expect(cornersOf(top)).toEqual([shown[0], shown[1], shown[0], shown[1]]);
    }
    for (const { path, data: file } of [...whole.files, ...cropped.files]) {
      // A PNG's EXIF chunk, and a WebP's.
      expect(Buffer.from(file).toString("latin1"), path).not.toMatch(/eXIf|EXIF/);
    }
  });

  it("is upright in Media's thumbnail", async () => {
    const thumbnail = await makeThumbnail(await turned(6), "image/png", codecs);
    const image = await decoded(thumbnail, decodeWebp);

    expect([image.width, image.height]).toEqual([64, 96]);
    expect(cornersOf(image)).toEqual(SHOWN[6]);
  });

  it("leaves a PNG without an orientation byte for byte as it was", async () => {
    const plain = await cornerPng(96, 64, 128);
    const before = await decoded(plain, decodePng);
    const now = await decodeOriginal(plain, "image/png");
    expect([now.width, now.height]).toEqual([before.width, before.height]);
    expect(Buffer.from(now.data).equals(Buffer.from(before.data))).toBe(true);

    const files = (await process({ ...item, data: plain })).files;
    expect((await process({ ...item, data: await turned(1) })).files).toEqual(files);
  });
});
