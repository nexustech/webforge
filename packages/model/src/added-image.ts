import {
  chromiumSize,
  exifOrientation,
  exportedFit,
  heightAtWidth,
  inPrintColours,
  MAX_IMAGE_PIXELS,
  type Size,
  shownSize,
  sniffImage,
  u16le,
  u32,
  u32le,
} from "./image-size.js";
import type { IMAGE_MIME_TYPES } from "./media.js";

// What becomes of a picture as it's added to Media (#2861), told from its header alone. One a site
// can't use as it is, is made into a JPEG or a PNG it can, once, as it's added: what's stored, and
// all that reads it (`sniffImage`, `decodableImage`, the export), is as it was.

/**
 * The most pixels a picture can have as it's added (200 megapixels, the largest photo a phone
 * takes): one over {@link MAX_IMAGE_PIXELS} is made smaller, and one over this is refused, undecoded.
 */
export const MAX_ADDED_PIXELS = 200_000_000;

/**
 * The pixels a picture over {@link MAX_IMAGE_PIXELS} is made with, at most: 24 megapixels, such as
 * 6000 × 4000. Well over what a page shows, and each export decodes and resizes it: one of 50
 * megapixels takes half as long again (32 s against 21 s, measured on a 2018 laptop).
 */
const REDUCED_PIXELS = 24_000_000;

/** The widest a picture is made: the most a canvas holds. */
const MAX_MADE_WIDTH = 16_383;

const pixels = ({ width, height }: Size) => width * height;

/** `size` at `width`, its shape kept; as it is at its own. */
const atWidth = (size: Size, width: number): Size =>
  width === size.width ? size : { width, height: heightAtWidth(size, width) };

/**
 * One pixel's width of a picture, at its full height. The export makes a wide picture smaller, so it
 * can fit whole and yet be too tall once it's cropped: one whose narrowest crop fits always does.
 */
const NARROWEST_CROP = { x: 0, y: 0, width: 0, height: 1 };

/** `size`, or with {@link REDUCED_PIXELS} at most if it has more than a site can use. */
const withFewerPixels = (size: Size) =>
  pixels(size) <= MAX_IMAGE_PIXELS ? size : reduced(size, REDUCED_PIXELS);

/**
 * The size to make a picture whose file came out over Media's 50 MB at `size`, as a detailed photo
 * made a PNG can: half its pixels, and {@link REDUCED_PIXELS} at most.
 */
export const lighterSize = (size: Size): Size =>
  reduced(size, Math.min(pixels(size) / 2, REDUCED_PIXELS));

/** The largest of `size`'s shape with `most` pixels, fewer than it has. */
function reduced(size: Size, most: number): Size {
  const shrink = Math.sqrt(most / pixels(size));
  let width = Math.max(1, Math.min(Math.floor(size.width * shrink), MAX_MADE_WIDTH));
  // Its height is rounded, which can leave it a line over.
  while (width > 1 && pixels(atWidth(size, width)) > most) width -= 1;
  return atWidth(size, width);
}

/**
 * The size a picture of `size` is used at: its own when a site can use it as it is; otherwise the
 * largest of its shape that the export takes ({@link exportedFit}) however it's cropped, with at
 * most {@link REDUCED_PIXELS} if it had too many. `undefined` for one too thin to fit at any.
 */
export function usableSize(size: Size): Size | undefined {
  const smaller = withFewerPixels(size);
  const fit = exportedFit(smaller, NARROWEST_CROP);
  if (!fit.tooTall) return smaller;
  return fit.width === undefined ? undefined : atWidth(size, fit.width);
}

/** A WebP, from its header: its size as it's shown, and what decides the type it becomes. */
export type SniffedWebp = Size & {
  /** The EXIF orientation it's shown at (1 to 8), which no browser turns a WebP by; 1 without one. */
  readonly orientation: number;
  readonly animated: boolean;
  /** Saved without loss, as a logo or a screenshot is. */
  readonly lossless: boolean;
  readonly transparent: boolean;
};

/** Chunk types, as their four letters read as a number. */
const RIFF = 0x52494646;
const WEBP = 0x57454250;
const VP8X = 0x56503858;
const VP8 = 0x56503820;
const VP8L = 0x5650384c;
const ALPH = 0x414c5048;
const EXIF = 0x45584946;

/** What the VP8X chunk's flags say: the WebP container specification's bits. */
const ANIMATION_FLAG = 0x02;

/** How many of a WebP's chunks are read: a still one has six at most, and what a program adds. */
const MAX_WEBP_CHUNKS = 64;

const u24le = (bytes: Uint8Array, at: number) => u16le(bytes, at) | ((bytes[at + 2] ?? 0) << 16);

/** The size a lossy WebP's frame at `at` gives: 14 bits each, after its start code. */
function lossySize(bytes: Uint8Array, at: number, end: number): Size | undefined {
  if (at + 10 > end) return undefined;
  if (bytes[at + 3] !== 0x9d || bytes[at + 4] !== 0x01 || bytes[at + 5] !== 0x2a) return undefined;
  return { width: u16le(bytes, at + 6) & 0x3fff, height: u16le(bytes, at + 8) & 0x3fff };
}

/** The size a lossless WebP's data at `at` gives, and whether it's transparent, after its mark. */
function losslessSize(
  bytes: Uint8Array,
  at: number,
  end: number,
): (Size & { readonly transparent: boolean }) | undefined {
  if (at + 5 > end || bytes[at] !== 0x2f) return undefined;
  const bits = u32le(bytes, at + 1);
  return {
    width: (bits & 0x3fff) + 1,
    height: ((bits >>> 14) & 0x3fff) + 1,
    transparent: ((bits >>> 28) & 1) === 1,
  };
}

/** Whether `bytes` say they are a WebP, whatever the rest holds. */
export const looksLikeWebp = (bytes: Uint8Array): boolean =>
  u32(bytes, 0) === RIFF && u32(bytes, 8) === WEBP;

/**
 * A WebP's size and kind from its header, without decoding it; `undefined` for anything else, one
 * cut short, and one whose picture isn't the size its header says, so a small claim can't bring in
 * a huge one. Read in place, at most {@link MAX_WEBP_CHUNKS} chunks.
 */
export function sniffWebp(bytes: Uint8Array): SniffedWebp | undefined {
  if (!looksLikeWebp(bytes)) return undefined;
  let canvas: Size | undefined;
  let picture: Size | undefined;
  let animated = false;
  let lossless = false;
  let transparent = false;
  let orientation: number | undefined;
  let at = 12;
  for (let read = 0; read < MAX_WEBP_CHUNKS && at + 8 <= bytes.length; read += 1) {
    const type = u32(bytes, at);
    const data = at + 8;
    const claimed = data + u32le(bytes, at + 4);
    const end = Math.min(claimed, bytes.length);
    if (type === VP8X && read === 0 && data + 10 <= end) {
      animated = ((bytes[data] ?? 0) & ANIMATION_FLAG) !== 0;
      canvas = { width: u24le(bytes, data + 4) + 1, height: u24le(bytes, data + 7) + 1 };
      // Its frames are inside other chunks, and it's refused whatever they hold.
      if (animated) break;
    } else if (type === ALPH) {
      transparent = true;
    } else if (type === VP8 && picture === undefined) {
      picture = lossySize(bytes, data, end);
      if (picture === undefined) return undefined;
    } else if (type === VP8L && picture === undefined) {
      const found = losslessSize(bytes, data, end);
      if (found === undefined) return undefined;
      picture = found;
      lossless = true;
      transparent = found.transparent;
    } else if (type === EXIF) {
      // Some programs put a JPEG's "Exif" and two zeros first.
      const tiff = u32(bytes, data) === 0x45786966 ? data + 6 : data;
      orientation ??= exifOrientation(bytes, tiff, end, "chromium");
    }
    // A chunk of an odd length has a byte more, to end on an even one.
    at = claimed + (claimed % 2);
  }
  const stored = animated ? canvas : picture;
  if (stored === undefined || stored.width <= 0 || stored.height <= 0) return undefined;
  if (canvas !== undefined && (canvas.width !== stored.width || canvas.height !== stored.height)) {
    return undefined;
  }
  return {
    ...shownSize(stored, orientation),
    orientation: orientation ?? 1,
    animated,
    lossless,
    transparent,
  };
}

/** How a picture is made into one a site can use: what `main/media/` asks its window for. */
export type ImageConversion = {
  /** The type it's made: a JPEG or a PNG stays one, and a WebP becomes one or the other. */
  readonly mimeType: (typeof IMAGE_MIME_TYPES)[number];
  /** The size it's made, the way up it's shown. */
  readonly width: number;
  readonly height: number;
  /** The turn the window makes itself, as no browser does (a WebP's): 1 when there's none. */
  readonly orientation: number;
  /**
   * Why, for the person: another type, screen colours, fewer pixels, or less height, whichever of
   * the last two decided its size.
   */
  readonly why: {
    readonly type: boolean;
    readonly printColours?: true;
    readonly size?: "large" | "tall";
  };
};

/** What becomes of a picture as it's added; see {@link addedImage}. */
export type AddedImage =
  | { readonly status: "as-is" }
  | { readonly status: "convert"; readonly to: ImageConversion }
  | {
      readonly status: "refused";
      readonly reason: "too-large" | "too-thin" | "animated" | "unreadable";
    };

/**
 * What becomes of the picture `bytes` hold as it's added to Media: stored as it is, converted, or
 * refused. `undefined` for what isn't a WebP, nor a JPEG or PNG with a size it can read. From its
 * header alone: nothing is decoded.
 */
export function addedImage(bytes: Uint8Array): AddedImage | undefined {
  const webp = sniffWebp(bytes);
  const image = webp ?? sniffImage(bytes);
  if (image === undefined) {
    return looksLikeWebp(bytes) ? { status: "refused", reason: "unreadable" } : undefined;
  }
  if (webp?.animated === true) return { status: "refused", reason: "animated" };
  const size = { width: image.width, height: image.height };
  if (pixels(size) > MAX_ADDED_PIXELS) return { status: "refused", reason: "too-large" };
  const fits = usableSize(size);
  if (fits === undefined) return { status: "refused", reason: "too-thin" };
  const smaller = fits.width !== size.width;
  const printColours = inPrintColours(bytes);
  if (webp === undefined && !smaller && !printColours) return { status: "as-is" };
  // Chromium turns a JPEG or PNG as it converts it, so what's made has the shape it shows.
  const usable = "mimeType" in image ? usableSize(chromiumSize(bytes, image)) : fits;
  if (usable === undefined) return { status: "refused", reason: "too-thin" };
  return {
    status: "convert",
    to: {
      mimeType:
        "mimeType" in image
          ? image.mimeType
          : image.lossless || image.transparent
            ? "image/png"
            : "image/jpeg",
      ...usable,
      orientation: webp?.orientation ?? 1,
      why: {
        type: webp !== undefined,
        ...(printColours ? { printColours } : {}),
        ...(smaller
          ? { size: exportedFit(withFewerPixels(size), NARROWEST_CROP).tooTall ? "tall" : "large" }
          : {}),
      },
    },
  };
}
