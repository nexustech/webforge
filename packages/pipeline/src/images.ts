import decodeJpeg, { init as initJpegDecode } from "@jsquash/jpeg/decode.js";
import encodeJpeg, { init as initJpegEncode } from "@jsquash/jpeg/encode.js";
import decodePng, { init as initPng } from "@jsquash/png/decode.js";
import encodePng from "@jsquash/png/encode.js";
import resize, { initResize } from "@jsquash/resize";
import type { WorkerResizeOptions } from "@jsquash/resize/meta.js";
import encodeWebp, { init as initWebpEncode } from "@jsquash/webp/encode.js";
import type { EncodeOptions as WebpEncodeOptions } from "@jsquash/webp/meta.js";
import {
  croppedArea,
  decodableImage,
  exportedFit,
  heightAtWidth,
  inPrintColours,
  isRecord,
  MAX_EXPORTED_IMAGE_HEIGHT,
  type MediaItem,
  pngOrientation,
  WIDEST_IMAGE,
} from "@webforge/model";
import type { ImageSource, ResolvedImage } from "@webforge/site-components";
import { z } from "zod";
import type {} from "./codec-globals.js";
import { onceUntilFailure } from "./once.js";
import type { CodecModules, ImageCache } from "./resources.js";
import { turnPixels } from "./turn-pixels.js";

/** Widths exported for each image, never wider than the original (X2). */
const IMAGE_WIDTHS = [640, 1280, WIDEST_IMAGE] as const;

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
 * An original that can't be decoded: its first bytes say it's another type than the one it's stored
 * as, or larger than `MAX_IMAGE_PIXELS` (S12), or its decoder finds the rest damaged (#2851). A small
 * file can claim a huge size, and a site file may come from anyone, so every decode checks first.
 */
export class UndecodableImageError extends Error {
  override readonly name = "UndecodableImageError";
}

/** A JPEG in print colours (CMYK), which the decoder can't read though nothing's wrong with it (#2880). */
export class PrintColoursError extends Error {
  override readonly name = "PrintColoursError";
}

/** An image taller than a WebP can be, at the size it's exported (#2851, `exportedFit`). */
export class ImageTooTallError extends Error {
  override readonly name = "ImageTooTallError";
}

/**
 * Whether `error` is a decoder's own, for a damaged file: mozjpeg's exits (`ExitStatus`, not an
 * `Error`), and the PNG decoder's fails to unwrap. Each then decodes the next image as if nothing had
 * happened. Anything else says nothing about the image: running out of memory is a `RangeError` or a
 * WebAssembly `RuntimeError`. Mozjpeg can also exit for that, which can't be told apart here; seen
 * only with images far over `MAX_IMAGE_PIXELS`, which it's never given.
 */
function isDamage(error: unknown): boolean {
  if (!isRecord(error)) return false;
  if (error.name === "ExitStatus") return true;
  return error instanceof Error && error.message.includes("unwrap_throw");
}

/**
 * An original's size from its header, if it can be decoded; else {@link UndecodableImageError}, or
 * {@link PrintColoursError} for one in print colours.
 */
function decodableSize(data: Uint8Array, mimeType: MediaItem["mimeType"]) {
  const size = decodableImage(data, mimeType);
  if (size === undefined) {
    throw new UndecodableImageError("The image is too large to decode, or not what it says it is");
  }
  if (inPrintColours(data)) throw new PrintColoursError("The image is in print colours (CMYK)");
  return size;
}

/**
 * Decodes an original JPEG or PNG, once its header says it may be; {@link UndecodableImageError} if
 * it doesn't, or the rest of the file is damaged.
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
  try {
    if (mimeType === "image/jpeg") return await decodeJpeg(bytes, { preserveOrientation: true });
    // jSquash has no such option for a PNG.
    return turnPixels(await decodePng(bytes), pngOrientation(data) ?? 1);
  } catch (error) {
    if (!isDamage(error)) throw error;
    throw new UndecodableImageError("The image's file is damaged", { cause: error });
  }
}

/**
 * A small WebP preview of an original image, {@link THUMBNAIL_WIDTH} pixels wide (or the
 * original's width, if narrower), for the editor's Media panel and image field. One too tall for a
 * WebP at that width is made narrower, so Media shows the image an export refuses (#2851).
 */
export async function makeThumbnail(
  data: Uint8Array,
  mimeType: MediaItem["mimeType"],
  codecs: CodecModules,
): Promise<Uint8Array> {
  await initCodecs(codecs);
  const original = await decodeOriginal(data, mimeType);
  const fitting = Math.floor((original.width * MAX_EXPORTED_IMAGE_HEIGHT) / original.height);
  const width = Math.max(1, Math.min(THUMBNAIL_WIDTH, original.width, fitting));
  // An image too thin to fit even 1 px wide is squashed to fit.
  const height = Math.min(heightAtWidth(original, width), MAX_EXPORTED_IMAGE_HEIGHT);
  const { thumbnail } = IMAGE_PRESETS;
  const scaled =
    width === original.width && height === original.height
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
  const { x, y, width, height } = croppedArea(image, crop);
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
      Math.min(plan.width, WIDEST_IMAGE),
    ]),
  ].sort((a, b) => a - b);
}

/**
 * The width of `plan`'s one file more, for where it shows across the window ({@link WINDOW_WIDTH}):
 * none for an image its other widths already give whole, or that would be too tall so wide (#2851).
 */
function windowWidthsFor(plan: Plan): number[] {
  const width = Math.min(plan.width, WINDOW_WIDTH);
  return width > WIDEST_IMAGE && heightAtWidth(plan, width) <= MAX_EXPORTED_IMAGE_HEIGHT
    ? [width]
    : [];
}

/** Which widths of an image to make: {@link widthsFor} or {@link windowWidthsFor}. */
type WidthsOf = (plan: Plan) => readonly number[];

/** One encoded width: its WebP and its fallback. */
type Encoded = {
  readonly width: number;
  readonly height: number;
  readonly webp: Uint8Array;
  readonly fallback: Uint8Array;
};

/** An image's plan and encodings. */
type Encodings = { readonly plan: Plan; readonly encoded: readonly Encoded[] };

/** The extension of an image's fallback files. */
const fallbackExtensionOf = (plan: Plan) => (plan.transparent ? "png" : "jpg");

/** `item`'s encodings at `widthsOf` its plan from `cache`, or `undefined` unless every one is there. */
async function fromCache(
  cache: ImageCache,
  original: ImageOriginal,
  item: MediaItem,
  widthsOf: WidthsOf,
): Promise<Encodings | undefined> {
  const stored = await cache.get(cacheKey(original, item, "plan"));
  if (stored === undefined) return undefined;
  let plan: Plan;
  try {
    const parsed = planSchema.safeParse(JSON.parse(new TextDecoder().decode(stored)));
    if (!parsed.success) return undefined;
    plan = parsed.data;
  } catch {
    return undefined;
  }
  const encoded: Encoded[] = [];
  for (const width of widthsOf(plan)) {
    const webp = await cache.get(cacheKey(original, item, `${width}.webp`));
    const fallback = await cache.get(
      cacheKey(original, item, `${width}.${fallbackExtensionOf(plan)}`),
    );
    if (webp === undefined || fallback === undefined) return undefined;
    encoded.push({ width, height: heightAtWidth(plan, width), webp, fallback });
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

/** Decodes, crops and encodes `data` at `widthsOf` its plan. */
async function encode(data: Uint8Array, item: MediaItem, widthsOf: WidthsOf): Promise<Encodings> {
  // The crop is cut before resizing, so every width shows the same part of the image (G14).
  const { original, plan } = await cutOriginal(data, item);
  const encoded: Encoded[] = [];
  for (const width of widthsOf(plan)) {
    const height = heightAtWidth(plan, width);
    const scaled =
      width === original.width
        ? original
        : await resize(original, { ...IMAGE_PRESETS.export.resize, width, height });
    encoded.push({
      width,
      height,
      webp: new Uint8Array(await encodeWebp(scaled, IMAGE_PRESETS.export.webp)),
      fallback: await encodeFallback(scaled, plan),
    });
  }
  return { plan, encoded };
}

/** Keeps `item`'s encodings in `cache`, the plan last: a build stopped before it encodes again. */
async function remember(
  cache: ImageCache,
  original: ImageOriginal,
  item: MediaItem,
  { plan, encoded }: Encodings,
): Promise<void> {
  for (const { width, webp, fallback } of encoded) {
    await cache.set(cacheKey(original, item, `${width}.webp`), webp);
    await cache.set(cacheKey(original, item, `${width}.${fallbackExtensionOf(plan)}`), fallback);
  }
  await cache.set(cacheKey(original, item, "plan"), new TextEncoder().encode(JSON.stringify(plan)));
}

/**
 * `item`'s encodings at `widthsOf` its plan: from `cache` if every one is there, else made and kept
 * in it. `undefined` if the original can't be read. {@link ImageTooTallError} for an image too tall
 * at the widest it's exported, told from its header and crop, so before anything is decoded.
 */
async function encodingsOf(
  item: MediaItem,
  original: ImageOriginal,
  codecs: CodecModules,
  cache: ImageCache | undefined,
  widthsOf: WidthsOf,
): Promise<Encodings | undefined> {
  const kept = cache === undefined ? undefined : await fromCache(cache, original, item, widthsOf);
  if (kept !== undefined) return kept;
  const data = await original.read();
  if (data === undefined) return undefined;
  if (exportedFit(decodableSize(data, item.mimeType), item.crop).tooTall) {
    throw new ImageTooTallError("The image is taller than an exported one can be");
  }
  await initCodecs(codecs);
  const made = await encode(data, item, widthsOf);
  if (cache !== undefined) await remember(cache, original, item, made);
  return made;
}

/** The files of `item`'s encodings: each width's WebP and its fallback. */
const filesOf = (item: MediaItem, { plan, encoded }: Encodings): ImageFile[] =>
  encoded.flatMap(({ width, webp, fallback }) => [
    { path: fileNameOf(item, width, "webp"), data: webp },
    { path: fileNameOf(item, width, fallbackExtensionOf(plan)), data: fallback },
  ]);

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
  const encodings = await encodingsOf(item, original, codecs, options.cache, widthsFor);
  if (encodings === undefined) return undefined;
  const { plan, encoded } = encodings;
  return {
    files: filesOf(item, encodings),
    image: resolvedImage(item, plan, encoded, assetsUrl, windowWidthsFor(plan)),
  };
}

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
  const encodings = await encodingsOf(item, original, codecs, cache, windowWidthsFor);
  return encodings === undefined ? undefined : filesOf(item, encodings);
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
 * source and a JPEG or PNG fallback, each with every width, under `assetsUrl`; with `windowWidths`,
 * both again with that width too, for where it shows across the window.
 */
function resolvedImage(
  item: MediaItem,
  plan: Plan,
  sizes: readonly { readonly width: number; readonly height: number }[],
  assetsUrl: string,
  windowWidths: readonly number[] = [],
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
    ...(windowWidths.length === 0 ? {} : { windowWide: setsAt([...widths, ...windowWidths]) }),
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
  const { width, height } = croppedArea(size, item.crop);
  const plan: Plan = {
    width,
    height,
    transparent: item.mimeType === "image/png",
  };
  const sizes = widthsFor(plan).map((width) => ({
    width,
    height: heightAtWidth(plan, width),
  }));
  return resolvedImage(item, plan, sizes, assetsUrl, windowWidthsFor(plan));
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
