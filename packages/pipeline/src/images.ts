import decodeJpeg, { init as initJpegDecode } from "@jsquash/jpeg/decode.js";
import encodeJpeg, { init as initJpegEncode } from "@jsquash/jpeg/encode.js";
import decodePng, { init as initPng } from "@jsquash/png/decode.js";
import encodePng from "@jsquash/png/encode.js";
import resize, { initResize } from "@jsquash/resize";
import type { WorkerResizeOptions } from "@jsquash/resize/meta.js";
import encodeWebp, { init as initWebpEncode } from "@jsquash/webp/encode.js";
import type { EncodeOptions as WebpEncodeOptions } from "@jsquash/webp/meta.js";
import { decodableImage, type MediaItem, pngOrientation } from "@webforge/model";
import type { ImageSource, ResolvedImage } from "@webforge/site-components";
import { z } from "zod";
import type {} from "./codec-globals.js";
import { onceUntilFailure } from "./once.js";
import type { CodecModules, ImageCache } from "./resources.js";
import { turnPixels } from "./turn-pixels.js";

/** Widths exported for each image, never wider than the original (X2). */
const IMAGE_WIDTHS = [640, 1280, 1920] as const;
const WIDEST = IMAGE_WIDTHS[2];

/**
 * The width a picture shown across the window comes in too (#2812), so it stays sharp on a screen
 * wider than 1920 px: never wider than the original either.
 */
const WINDOW_WIDTH = 2560;

const WEBP_QUALITY = 80;
export const JPEG_QUALITY = 80;

/** Where a page at the site root finds the exported images. */
const ASSETS_URL = "assets/img/";

/** Width of the previews the editor shows of Media images (1.16). */
const THUMBNAIL_WIDTH = 320;

/**
 * How each kind of image is resized and encoded, written once here (#1682).
 * - `export`: the exported site's images, jSquash's best (Lanczos 3 in linear RGB, WebP's default
 *   method).
 * - `thumbnail`: the editor's previews, shown at 64–160 px, in under half the time. A Mitchell
 *   filter on the stored colours, and WebP's fastest method. The export's resize took two thirds of
 *   a thumbnail's time, most of it working in linear RGB. A triangle filter was quicker still, but
 *   drew moiré in fine detail (#1682).
 */
const IMAGE_PRESETS = {
  export: { resize: {}, webp: { quality: WEBP_QUALITY } },
  thumbnail: {
    resize: { method: "mitchell", linearRGB: false },
    webp: { quality: WEBP_QUALITY, method: 0 },
  },
} as const satisfies Record<
  string,
  {
    readonly resize: Partial<Omit<WorkerResizeOptions, "premultiply">>;
    readonly webp: Partial<WebpEncodeOptions>;
  }
>;

/** The browser's `ImageData`, which jSquash creates and expects. Node has none. */
class NodeImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly colorSpace = "srgb";

  constructor(data: Uint8ClampedArray, width: number, height?: number) {
    this.data = data;
    this.width = width;
    this.height = height ?? data.length / 4 / width;
  }
}

/**
 * Gives jSquash the `ImageData` it constructs, where the runtime has none (Node). Only then:
 * a browser's own is never replaced, and nothing else on the global changes.
 */
function provideImageData(): void {
  if (!("ImageData" in globalThis)) {
    Object.defineProperty(globalThis, "ImageData", {
      value: NodeImageData,
      configurable: true,
      writable: true,
    });
  }
}

let prepare: (() => Promise<void>) | undefined;

/**
 * Prepares the codecs once per process: jSquash keeps its modules in module-level state. A failed
 * preparation isn't kept, so the next image tries again (R15).
 */
export function initCodecs(codecs: CodecModules): Promise<void> {
  prepare ??= onceUntilFailure(async () => {
    provideImageData();
    await Promise.all([
      initJpegDecode(codecs.jpegDecode),
      initJpegEncode(codecs.jpegEncode),
      initPng(codecs.png),
      initWebpEncode(codecs.webpEncode),
      initResize(codecs.resize),
    ]);
  });
  return prepare();
}

/**
 * An original that isn't decoded (S12): its first bytes say it's another type than the one it's
 * stored as, or larger than `MAX_IMAGE_PIXELS`. A small file can claim a huge size, and a site file
 * may come from anyone, so every decode checks first.
 */
export class UndecodableImageError extends Error {
  override readonly name = "UndecodableImageError";
}

/** An original's size from its header, if it may be decoded; else {@link UndecodableImageError}. */
function decodableSize(data: Uint8Array, mimeType: MediaItem["mimeType"]) {
  const size = decodableImage(data, mimeType);
  if (size === undefined) {
    throw new UndecodableImageError("The image is too large to decode, or not what it says it is");
  }
  return size;
}

/**
 * Decodes an original JPEG or PNG, once its header says it may be ({@link UndecodableImageError}).
 * It's turned the way up its EXIF says, as a phone's photo is stored (#2597) and a PNG can be
 * (#2792), as browsers show it and `sniffImage` sizes it: what's encoded from it carries no EXIF.
 */
export async function decodeOriginal(
  data: Uint8Array,
  mimeType: MediaItem["mimeType"],
): Promise<ImageData> {
  decodableSize(data, mimeType);
  // The decoders take an ArrayBuffer; copy so a view into a larger buffer cannot leak extra bytes.
  // Not `data.slice()`: a Node `Buffer`'s is a view still.
  const bytes = new Uint8Array(data).buffer;
  if (mimeType === "image/jpeg") return decodeJpeg(bytes, { preserveOrientation: true });
  // jSquash has no such option for a PNG.
  return turnPixels(await decodePng(bytes), pngOrientation(data) ?? 1);
}

/**
 * A small WebP preview of an original image, {@link THUMBNAIL_WIDTH} pixels wide (or the
 * original's width, if narrower), for the editor's Media panel and image field.
 */
export async function makeThumbnail(
  data: Uint8Array,
  mimeType: MediaItem["mimeType"],
  codecs: CodecModules,
): Promise<Uint8Array> {
  await initCodecs(codecs);
  const original = await decodeOriginal(data, mimeType);
  const width = Math.min(THUMBNAIL_WIDTH, original.width);
  const height = Math.max(1, Math.round((original.height * width) / original.width));
  const { thumbnail } = IMAGE_PRESETS;
  const scaled =
    width === original.width
      ? original
      : await resize(original, {
          ...thumbnail.resize,
          // Only a PNG may be transparent, whose edges would fringe unless premultiplied.
          premultiply: mimeType === "image/png",
          width,
          height,
        });
  return new Uint8Array(await encodeWebp(scaled, thumbnail.webp));
}

/** The part of `image` inside `crop` (fractions of it), as a new image; at least 1 × 1 pixel. */
export function cropPixels(image: ImageData, crop: NonNullable<MediaItem["crop"]>): ImageData {
  const x = Math.min(Math.round(crop.x * image.width), image.width - 1);
  const y = Math.min(Math.round(crop.y * image.height), image.height - 1);
  const width = Math.max(1, Math.min(Math.round(crop.width * image.width), image.width - x));
  const height = Math.max(1, Math.min(Math.round(crop.height * image.height), image.height - y));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(start, start + width * 4), row * width * 4);
  }
  return new ImageData(data, width, height);
}

/**
 * The focal point as CSS `object-position`, measured in the exported (cropped) image: e.g.
 * `30% 50%`. `undefined` without a focal point, so the browser's centre applies.
 */
function objectPositionOf(item: MediaItem): string | undefined {
  if (item.focal === undefined) {
    return undefined;
  }
  const crop = item.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const percent = (point: number, start: number, size: number) =>
    Math.round(Math.min(Math.max((point - start) / size, 0), 1) * 100);
  return `${percent(item.focal.x, crop.x, crop.width)}% ${percent(item.focal.y, crop.y, crop.height)}%`;
}

/** One exported image file. */
type ImageFile = { readonly path: string; readonly data: Uint8Array };

/** The files and markup data of one processed image. */
export type ProcessedImage = {
  readonly files: readonly ImageFile[];
  readonly image: ResolvedImage;
};

function hasTransparency(image: ImageData): boolean {
  for (let alpha = 3; alpha < image.data.length; alpha += 4) {
    if (image.data[alpha] !== 255) {
      return true;
    }
  }
  return false;
}

/**
 * What an image's encoding depends on besides the original: change any setting here and every
 * cached image is encoded again.
 */
const ENCODING = `webp${WEBP_QUALITY}-jpeg${JPEG_QUALITY}-widths${IMAGE_WIDTHS.join(".")}`;

/** The cut-to-crop size of an image, and whether its fallback is a PNG for its transparency. */
const planSchema = z.strictObject({
  width: z.int().positive(),
  height: z.int().positive(),
  transparent: z.boolean(),
});
type Plan = z.infer<typeof planSchema>;

/** The original of an image to process: its SHA-256, and its bytes, read only when needed. */
export type ImageOriginal = {
  readonly hash: string;
  readonly read: () => Promise<Uint8Array | undefined>;
};

/** `item`'s crop as a cache key part: `whole` without one. */
export function cropKey(item: MediaItem): string {
  return item.crop === undefined
    ? "whole"
    : [item.crop.x, item.crop.y, item.crop.width, item.crop.height]
        .map((value) => value.toFixed(6))
        .join(",");
}

/** The cache key of `item`'s `part`: its plan, or one width in one format. */
function cacheKey(original: ImageOriginal, item: MediaItem, part: string): string {
  return `${ENCODING}/${original.hash}/${cropKey(item)}/${part}`;
}

/** The widths an image of `plan`'s size is exported at, smallest first (X2). */
function widthsFor(plan: Plan): number[] {
  return [
    ...new Set([
      ...IMAGE_WIDTHS.filter((width) => width < plan.width),
      Math.min(plan.width, WIDEST),
    ]),
  ].sort((a, b) => a - b);
}

/**
 * The width of `plan`'s one file more, for where it shows across the window ({@link WINDOW_WIDTH}):
 * none for an image its other widths already give whole.
 */
const windowWidthFor = (plan: Plan) =>
  plan.width > WIDEST ? Math.min(plan.width, WINDOW_WIDTH) : undefined;

/** One encoded width: its WebP and its fallback. */
type Encoded = {
  readonly width: number;
  readonly height: number;
  readonly webp: Uint8Array;
  readonly fallback: Uint8Array;
};

/** An image's plan and encodings. */
type Encodings = { readonly plan: Plan; readonly encoded: readonly Encoded[] };

/** How high an image of `plan`'s size is, `width` pixels wide. */
const heightAt = (plan: Plan, width: number) => Math.round((plan.height * width) / plan.width);

/** The extension of an image's fallback files. */
const fallbackExtensionOf = (plan: Plan) => (plan.transparent ? "png" : "jpg");

/** `item`'s plan from `cache`, or `undefined` without one it can read. */
async function cachedPlan(
  cache: ImageCache,
  original: ImageOriginal,
  item: MediaItem,
): Promise<Plan | undefined> {
  const stored = await cache.get(cacheKey(original, item, "plan"));
  if (stored === undefined) return undefined;
  try {
    return planSchema.safeParse(JSON.parse(new TextDecoder().decode(stored))).data;
  } catch {
    return undefined;
  }
}

/** One width of `item` from `cache`, or `undefined` unless both its files are there. */
async function cachedWidth(
  cache: ImageCache,
  original: ImageOriginal,
  item: MediaItem,
  plan: Plan,
  width: number,
): Promise<Encoded | undefined> {
  const webp = await cache.get(cacheKey(original, item, `${width}.webp`));
  const fallback = await cache.get(
    cacheKey(original, item, `${width}.${fallbackExtensionOf(plan)}`),
  );
  if (webp === undefined || fallback === undefined) return undefined;
  return { width, height: heightAt(plan, width), webp, fallback };
}

/** `item`'s encodings from `cache`, or `undefined` unless every one is there. */
async function fromCache(
  cache: ImageCache,
  original: ImageOriginal,
  item: MediaItem,
): Promise<Encodings | undefined> {
  const plan = await cachedPlan(cache, original, item);
  if (plan === undefined) return undefined;
  const encoded: Encoded[] = [];
  for (const width of widthsFor(plan)) {
    const entry = await cachedWidth(cache, original, item, plan, width);
    if (entry === undefined) return undefined;
    encoded.push(entry);
  }
  return { plan, encoded };
}

/** `data` decoded and cut to `item`'s crop, with what it's exported as. */
async function cutOriginal(data: Uint8Array, item: MediaItem) {
  const decoded = await decodeOriginal(data, item.mimeType);
  const original = item.crop === undefined ? decoded : cropPixels(decoded, item.crop);
  const plan: Plan = {
    width: original.width,
    height: original.height,
    transparent: item.mimeType === "image/png" && hasTransparency(original),
  };
  return { original, plan };
}

/** `image` as its fallback: a PNG for transparency, else a JPEG. */
async function encodeFallback(image: ImageData, plan: Plan): Promise<Uint8Array> {
  return new Uint8Array(
    plan.transparent ? await encodePng(image) : await encodeJpeg(image, { quality: JPEG_QUALITY }),
  );
}

/** `original`, cut to its crop already, resized to `width` and encoded in both formats. */
async function encodeWidth(original: ImageData, plan: Plan, width: number): Promise<Encoded> {
  const height = heightAt(plan, width);
  const scaled =
    width === original.width
      ? original
      : await resize(original, { ...IMAGE_PRESETS.export.resize, width, height });
  return {
    width,
    height,
    webp: new Uint8Array(await encodeWebp(scaled, IMAGE_PRESETS.export.webp)),
    fallback: await encodeFallback(scaled, plan),
  };
}

/** Decodes, crops and encodes `data` at every width. */
async function encode(data: Uint8Array, item: MediaItem): Promise<Encodings> {
  // The crop is cut before resizing, so every width shows the same part of the image (G14).
  const { original, plan } = await cutOriginal(data, item);
  const encoded: Encoded[] = [];
  for (const width of widthsFor(plan)) {
    encoded.push(await encodeWidth(original, plan, width));
  }
  return { plan, encoded };
}

/** Keeps one width of `item` in `cache`. */
async function rememberWidth(
  cache: ImageCache,
  original: ImageOriginal,
  item: MediaItem,
  plan: Plan,
  { width, webp, fallback }: Encoded,
): Promise<void> {
  await cache.set(cacheKey(original, item, `${width}.webp`), webp);
  await cache.set(cacheKey(original, item, `${width}.${fallbackExtensionOf(plan)}`), fallback);
}

/** Keeps `item`'s encodings in `cache`, the plan last: a plan is only there with all its files. */
async function remember(
  cache: ImageCache,
  original: ImageOriginal,
  item: MediaItem,
  { plan, encoded }: Encodings,
): Promise<void> {
  for (const entry of encoded) await rememberWidth(cache, original, item, plan, entry);
  await cache.set(cacheKey(original, item, "plan"), new TextEncoder().encode(JSON.stringify(plan)));
}

/**
 * Converts an original image into responsive WebP files plus a JPEG fallback (PNG when the image
 * has transparency), at each of {@link IMAGE_WIDTHS} up to the original's width (X2), cut to the
 * image's crop first. The result carries the image's alt text and its focal point.
 * `assetsUrl` is the path from a page at the site root to `assets/img/`.
 *
 * With a `cache`, an image encoded before (the same original, crop and settings) comes from it:
 * its bytes aren't read and nothing is encoded (R15). `undefined` if the original can't be read.
 */
export async function processImage(
  item: MediaItem,
  original: ImageOriginal,
  codecs: CodecModules,
  options: { readonly cache?: ImageCache | undefined; readonly assetsUrl?: string } = {},
): Promise<ProcessedImage | undefined> {
  const assetsUrl = options.assetsUrl ?? ASSETS_URL;
  let encodings =
    options.cache === undefined ? undefined : await fromCache(options.cache, original, item);
  if (encodings === undefined) {
    const data = await original.read();
    if (data === undefined) return undefined;
    await initCodecs(codecs);
    encodings = await encode(data, item);
    if (options.cache !== undefined) await remember(options.cache, original, item, encodings);
  }

  const { plan, encoded } = encodings;
  return {
    files: encoded.flatMap((entry) => filesOf(item, plan, entry)),
    image: resolvedImage(item, plan, encoded, assetsUrl, windowWidthFor(plan)),
  };
}

/** One width's files: its WebP and its fallback. */
const filesOf = (item: MediaItem, plan: Plan, entry: Encoded): ImageFile[] => [
  { path: fileNameOf(item, entry.width, "webp"), data: entry.webp },
  { path: fileNameOf(item, entry.width, fallbackExtensionOf(plan)), data: entry.fallback },
];

/**
 * The files `processImage` leaves out of `item`'s: the width its `windowWide` adds, for a picture a
 * page shows across the window (#2812). Which pages do is known only once they're drawn, so the
 * original is decoded again, unless `cache` has them. None for an image with no such width, and
 * `undefined` if the original can't be read.
 */
export async function windowWideFiles(
  item: MediaItem,
  original: ImageOriginal,
  codecs: CodecModules,
  cache?: ImageCache | undefined,
): Promise<readonly ImageFile[] | undefined> {
  const kept = cache === undefined ? undefined : await cachedPlan(cache, original, item);
  const keptWidth = kept === undefined ? undefined : windowWidthFor(kept);
  if (cache !== undefined && kept !== undefined && keptWidth !== undefined) {
    const entry = await cachedWidth(cache, original, item, kept, keptWidth);
    if (entry !== undefined) return filesOf(item, kept, entry);
  }
  const data = await original.read();
  if (data === undefined) return undefined;
  await initCodecs(codecs);
  const { original: pixels, plan } = await cutOriginal(data, item);
  const width = windowWidthFor(plan);
  if (width === undefined) return [];
  const entry = await encodeWidth(pixels, plan, width);
  if (cache !== undefined) await rememberWidth(cache, original, item, plan, entry);
  return filesOf(item, plan, entry);
}

/**
 * `item` for a picture of a page only (#2129, `PictureOnly`): one file at its own size, so a
 * picture's build takes a moment. The original's bytes as they are, their size read from their
 * header, with nothing decoded or encoded; a cropped image, whose crop needs its pixels, decoded,
 * cut and encoded once, as a JPEG (a PNG with transparency), with no WebP and no other sizes.
 * `undefined` if the original can't be read.
 */
export async function pictureImage(
  item: MediaItem,
  original: ImageOriginal,
  codecs: CodecModules,
): Promise<ProcessedImage | undefined> {
  let data = await original.read();
  if (data === undefined) return undefined;
  // A PNG kept as a PNG, as `plannedImage` takes it: its transparency isn't read.
  let plan: Plan = {
    ...decodableSize(data, item.mimeType),
    transparent: item.mimeType === "image/png",
  };
  if (item.crop !== undefined) {
    await initCodecs(codecs);
    const cut = await cutOriginal(data, item);
    plan = cut.plan;
    data = await encodeFallback(cut.original, plan);
  }
  const path = fileNameOf(item, plan.width, fallbackExtensionOf(plan));
  // No WebP: the one file as it is.
  return {
    files: [{ path, data }],
    image: { ...resolvedImage(item, plan, [plan], ASSETS_URL), sources: [] },
  };
}

/** An exported image file's name: `cakes-800.webp`. */
const fileNameOf = (item: MediaItem, width: number, extension: string) =>
  `${item.name}-${width}.${extension}`;

/**
 * `item` as pages place it, from its plan and the sizes it's exported at (smallest first): a WebP
 * source and a JPEG or PNG fallback, each with every width, under `assetsUrl`; with `windowWidth`,
 * both again with that width too, for where it shows across the window.
 */
function resolvedImage(
  item: MediaItem,
  plan: Plan,
  sizes: readonly { readonly width: number; readonly height: number }[],
  assetsUrl: string,
  windowWidth?: number | undefined,
): ResolvedImage {
  const fallbackExtension = fallbackExtensionOf(plan);
  const widths = sizes.map(({ width }) => width);
  const setsAt = (each: readonly number[]) => {
    const srcset = (extension: string) =>
      each.map((width) => `${assetsUrl}${fileNameOf(item, width, extension)} ${width}w`).join(", ");
    const sources: readonly ImageSource[] = [{ type: "image/webp", srcset: srcset("webp") }];
    const fallback: ImageSource = {
      type: plan.transparent ? "image/png" : "image/jpeg",
      srcset: srcset(fallbackExtension),
    };
    return { sources, fallback };
  };
  const largest = sizes.at(-1) ?? plan;
  const objectPosition = objectPositionOf(item);
  return {
    ...setsAt(widths),
    src: `${assetsUrl}${fileNameOf(item, largest.width, fallbackExtension)}`,
    ...(windowWidth === undefined ? {} : { windowWide: setsAt([...widths, windowWidth]) }),
    width: largest.width,
    height: largest.height,
    alt: item.alt ?? "",
    ...(objectPosition === undefined ? {} : { objectPosition }),
  };
}

/**
 * `item` as the export names and sizes it, worked out from its size in Media (`size`, before any
 * crop) rather than from its pixels, so nothing is read or encoded: what Advanced mode's CSS tab
 * shows (3.14). The crop and widths are the export's own; only the fallback's type is assumed, as
 * the export tells it from the pixels: a PNG's is taken to be a PNG, for its transparency, where an
 * opaque one is exported with a JPEG.
 */
export function plannedImage(
  item: MediaItem,
  size: { readonly width: number; readonly height: number },
  assetsUrl = ASSETS_URL,
): ResolvedImage {
  // As `cropPixels` cuts it.
  const crop = item.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const x = Math.min(Math.round(crop.x * size.width), size.width - 1);
  const y = Math.min(Math.round(crop.y * size.height), size.height - 1);
  const plan: Plan = {
    width: Math.max(1, Math.min(Math.round(crop.width * size.width), size.width - x)),
    height: Math.max(1, Math.min(Math.round(crop.height * size.height), size.height - y)),
    transparent: item.mimeType === "image/png",
  };
  const sizes = widthsFor(plan).map((width) => ({
    width,
    height: Math.round((plan.height * width) / plan.width),
  }));
  return resolvedImage(item, plan, sizes, assetsUrl, windowWidthFor(plan));
}

/**
 * Where `image`'s file for across the window is, from the site's root (`assets/img/shop-2560.jpg`):
 * the fallback's, beside its WebP. A page names it only if it shows the picture so (#2812).
 */
export const windowWideUrl = (image: ResolvedImage): string | undefined =>
  image.windowWide?.fallback.srcset.split(", ").at(-1)?.split(" ")[0];

/** `images` without their files for across the window, so no page offers one (#2812). */
export const withoutWindowWide = (
  images: ReadonlyMap<string, ResolvedImage>,
): ReadonlyMap<string, ResolvedImage> =>
  new Map(
    [...images].map(([id, { windowWide: _none, ...image }]): [string, ResolvedImage] => [
      id,
      image,
    ]),
  );

/**
 * Rewrites an image's URLs for a page `prefix` away from the site root: `../` per folder level, or
 * the root itself for the "Page not found" page (`/` or the web address, F-ED-20).
 */
export function imageAt(image: ResolvedImage, prefix: string): ResolvedImage {
  if (prefix === "") {
    return image;
  }
  const relocate = (srcset: string) =>
    srcset
      .split(", ")
      .map((entry) => `${prefix}${entry}`)
      .join(", ");
  const setsOf = ({ sources, fallback }: Pick<ResolvedImage, "sources" | "fallback">) => ({
    sources: sources.map((source) => ({ ...source, srcset: relocate(source.srcset) })),
    fallback: { ...fallback, srcset: relocate(fallback.srcset) },
  });
  return {
    ...image,
    ...setsOf(image),
    src: `${prefix}${image.src}`,
    ...(image.windowWide === undefined ? {} : { windowWide: setsOf(image.windowWide) }),
  };
}
