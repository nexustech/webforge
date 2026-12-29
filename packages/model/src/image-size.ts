import type { IMAGE_MIME_TYPES, ImageCrop } from "./media.js";

/**
 * The most pixels an image may have (50 megapixels, e.g. 8660 × 5774). A small file can claim a
 * huge size, and decoding it for thumbnails and the export would exhaust memory: one with more is
 * made smaller as it's added (`addedImage`, #2861), and every decode refuses one that came in a site
 * file (S12).
 */
export const MAX_IMAGE_PIXELS = 50_000_000;

/** The widest a site's pages show an image as a rule (X2): a wider one is made this wide. */
export const WIDEST_IMAGE = 1920;

/**
 * The tallest an exported image can be, in pixels: the most a WebP holds (#2851). An image taller
 * than this at the size it's exported stops the build, which names it.
 */
export const MAX_EXPORTED_IMAGE_HEIGHT = 16_383;

/** An image's type and the size it's shown at, turned the way up it says, from its first bytes. */
export type SniffedImage = {
  readonly mimeType: (typeof IMAGE_MIME_TYPES)[number];
  readonly width: number;
  readonly height: number;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const u16 = (bytes: Uint8Array, at: number) =>
  ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
export const u32 = (bytes: Uint8Array, at: number) => u16(bytes, at) * 0x10000 + u16(bytes, at + 2);

/** Two bytes, and four, the lowest first: a WebP's, a ZIP's and an old Office file's. */
export const u16le = (bytes: Uint8Array, at: number): number =>
  (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
export const u32le = (bytes: Uint8Array, at: number): number =>
  u16le(bytes, at + 2) * 0x10000 + u16le(bytes, at);

/** A width and a height, in pixels. */
export type Size = { readonly width: number; readonly height: number };

/** The pixels of an image of `size` that `crop` keeps, at least 1 × 1: all of it without one. */
export function croppedArea(
  size: Size,
  crop: ImageCrop | undefined,
): Size & { readonly x: number; readonly y: number } {
  if (crop === undefined) return { x: 0, y: 0, width: size.width, height: size.height };
  const x = Math.min(Math.round(crop.x * size.width), size.width - 1);
  const y = Math.min(Math.round(crop.y * size.height), size.height - 1);
  return {
    x,
    y,
    width: Math.max(1, Math.min(Math.round(crop.width * size.width), size.width - x)),
    height: Math.max(1, Math.min(Math.round(crop.height * size.height), size.height - y)),
  };
}

/** An image's focal point and crop, as fractions of the original. */
type Cut = {
  readonly focal?: { readonly x: number; readonly y: number } | undefined;
  readonly crop?: ImageCrop | undefined;
};

/**
 * Where `item`'s focal point is inside its crop, as fractions of the crop: its nearest edge when
 * it's outside, `undefined` without one.
 */
export function focalInCrop({ focal, crop }: Cut): { x: number; y: number } | undefined {
  if (focal === undefined) return undefined;
  const { x, y, width, height } = crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const inside = (point: number, start: number, size: number) =>
    Math.min(Math.max((point - start) / size, 0), 1);
  return { x: inside(focal.x, x, width), y: inside(focal.y, y, height) };
}

/** {@link focalInCrop} as CSS `object-position` for the cropped image: `30% 50%`. */
export function focalPosition(item: Cut): string | undefined {
  const focal = focalInCrop(item);
  return focal && `${Math.round(focal.x * 100)}% ${Math.round(focal.y * 100)}%`;
}

/** How high an image of `size` is made `width` pixels wide: at least 1, however thin a line it is. */
export const heightAtWidth = (size: Size, width: number): number =>
  Math.max(1, Math.round((size.height * width) / size.width));

/** Whether an image of `size`, cut to `crop`, is too tall at the widest it's exported (X2). */
function tooTall(size: Size, crop: ImageCrop | undefined): boolean {
  const shown = croppedArea(size, crop);
  const height = heightAtWidth(shown, Math.min(shown.width, WIDEST_IMAGE));
  return height > MAX_EXPORTED_IMAGE_HEIGHT;
}

/** Whether an image can be exported, or how wide the whole of it must be made first. */
type ExportedFit =
  | { readonly tooTall: false }
  | {
      readonly tooTall: true;
      /** The widest the whole image fits at; `undefined` when it's too thin to fit at any width. */
      readonly width: number | undefined;
    };

/**
 * Whether an image of `size`, cut to `crop`, is too tall to export (#2851), and the width that would
 * fit if so. Told from its size alone, so nothing is decoded: the export refuses such an image by
 * name.
 */
export function exportedFit(size: Size, crop?: ImageCrop): ExportedFit {
  if (!tooTall(size, crop)) return { tooTall: false };
  const { height } = croppedArea(size, crop);
  // Rounding a crop's edges can leave it a pixel too tall at the first width.
  for (
    let width = Math.floor((size.width * MAX_EXPORTED_IMAGE_HEIGHT) / height);
    width >= 1;
    width -= 1
  ) {
    if (!tooTall({ width, height: heightAtWidth(size, width) }, crop))
      return { tooTall: true, width };
  }
  return { tooTall: true, width: undefined };
}

/** `stored` as `orientation` shows it: a quarter turn (5 to 8) swaps its width and height. */
export const shownSize = (stored: Size, orientation: number | undefined): Size =>
  orientation !== undefined && orientation >= 5 && orientation <= 8
    ? { width: stored.height, height: stored.width }
    : stored;

/** The CRC-32 of `bytes` from `start` to `end`, as a PNG chunk is checked by. */
export function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let at = start; at < end; at += 1) {
    crc ^= bytes[at] ?? 0;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** PNG chunk types, as the four letters read as a number. */
const IHDR = 0x49484452;
const IDAT = 0x49444154;
const EXIF_CHUNK = 0x65584966; // "eXIf"

/** What a PNG chunk has besides its data: its length, its type and its checksum. */
const CHUNK_FRAME = 12;

/** How many of a PNG's chunks are read, looking for its EXIF: far more than come before its pixels. */
const MAX_PNG_CHUNKS = 64;

/** How many bytes of EXIF chunks are checksummed: as much as a JPEG's EXIF can hold. */
const MAX_EXIF_CHECKED = 65_536;

/**
 * The orientation (1 to 8) a PNG's EXIF says it's shown at, or `undefined` for one that says none.
 * As Chromium reads it, which draws the canvas: from the first `eXIf` chunk whose checksum is
 * right, whatever it holds, and only one before the image data. The size here and the export's
 * pixels both come from this one reader, so they agree. A crafted file costs next to nothing: it's
 * read in place, and past {@link MAX_PNG_CHUNKS} or {@link MAX_EXIF_CHECKED} it has no orientation.
 */
export function pngOrientation(bytes: Uint8Array): number | undefined {
  let at = PNG_SIGNATURE.length;
  let checksLeft = MAX_EXIF_CHECKED;
  for (let read = 0; read < MAX_PNG_CHUNKS && at + CHUNK_FRAME <= bytes.length; read += 1) {
    const length = u32(bytes, at);
    const type = u32(bytes, at + 4);
    const data = at + 8;
    const end = data + length;
    if (type === IDAT || end + 4 > bytes.length) return undefined;
    if (type === EXIF_CHUNK) {
      if (length > checksLeft) return undefined;
      checksLeft -= length;
      if (crc32(bytes, at + 4, end) === u32(bytes, end)) {
        return exifOrientation(bytes, data, end, "chromium");
      }
    }
    at = end + 4;
  }
  return undefined;
}

/** A PNG's width and height, as it's shown, from its IHDR chunk, which must come first. */
function pngSize(bytes: Uint8Array): Size | undefined {
  // Signature (8), chunk length (4), "IHDR" (4), then width and height.
  if (u32(bytes, 12) !== IHDR) return undefined;
  return shownSize({ width: u32(bytes, 16), height: u32(bytes, 20) }, pngOrientation(bytes));
}

/** Start-of-frame markers, which carry the size; C4 (DHT), C8 (JPG) and CC (DAC) are not. */
const JPEG_FRAME_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/** What an APP1 segment starts with when it holds EXIF: "Exif" and two zeros. */
const EXIF_SIGNATURE = [0x45, 0x78, 0x69, 0x66, 0, 0];

/**
 * The orientation given by the EXIF in `bytes` from `tiff` (its TIFF header) to `end`; `undefined`
 * if it gives none. Read from its first directory, which holds the picture's own tags; nothing past
 * `end` is read, whatever its offsets and counts claim. Read in place: a crafted file can hold
 * millions of segments, and a view of each would hold the app up for seconds.
 *
 * Its two readers differ over a damaged entry, and each picture's size follows the one that turns
 * its pixels. `jsquash` (a JPEG's) takes the first entry with the tag, without checking its type
 * or count, though its value may be no orientation there is. `chromium` (a PNG's, and any picture's
 * that Chromium converts, #2861) takes the first that is one short from 1 to 8.
 */
export function exifOrientation(
  bytes: Uint8Array,
  tiff: number,
  end: number,
  as: "jsquash" | "chromium",
): number | undefined {
  if (tiff + 8 > end) return undefined;
  const littleEndian = u16(bytes, tiff) === 0x4949; // "II"; "MM" is big-endian.
  if (!littleEndian && u16(bytes, tiff) !== 0x4d4d) return undefined;
  const short = (at: number) =>
    littleEndian ? (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) : u16(bytes, at);
  const long = (at: number) =>
    littleEndian ? short(at + 2) * 0x10000 + short(at) : short(at) * 0x10000 + short(at + 2);
  if (short(tiff + 2) !== 42) return undefined;
  const directory = tiff + long(tiff + 4);
  if (directory + 2 > end) return undefined;
  const count = short(directory);
  for (let entry = 0; entry < count; entry += 1) {
    // Its tag (2 bytes), type (2), count (4) and value (4).
    const at = directory + 2 + entry * 12;
    if (at + 12 > end) return undefined;
    if (short(at) !== 0x0112) continue;
    const value = short(at + 8);
    if (as === "jsquash") return value === 0 ? undefined : value;
    // Type 3 is a short.
    if (short(at + 2) === 3 && long(at + 4) === 1 && value >= 1 && value <= 8) return value;
  }
  return undefined;
}

/** Whether a JPEG segment's data, from `start`, is EXIF. */
function isExif(bytes: Uint8Array, start: number): boolean {
  for (let index = 0; index < EXIF_SIGNATURE.length; index += 1) {
    if (bytes[start + index] !== EXIF_SIGNATURE[index]) return false;
  }
  return true;
}

/**
 * How many segments (and fill bytes) are read after a JPEG's frame header, looking for its EXIF:
 * far more than a real photo has there, and few enough that a crafted file costs nothing.
 */
const MAX_READ_AFTER_FRAME = 64;

/**
 * Width and height from a JPEG's first start-of-frame segment, as the photo is shown: a phone
 * stores one taken upright on its side, with an EXIF orientation that turns it (#2597), and a
 * quarter turn (5 to 8) swaps the two. `jsquash`, the export's decoder, turns the pixels by the first
 * EXIF that gives an orientation; `chromium` goes by the first EXIF alone, whatever it holds.
 */
function jpegSize(bytes: Uint8Array, as: "jsquash" | "chromium"): Size | undefined {
  let at = 2;
  let stored: Size | undefined;
  let orientation: number | undefined;
  let orientationRead = false;
  let readAfterFrame = 0;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    if (stored !== undefined) {
      readAfterFrame += 1;
      if (readAfterFrame > MAX_READ_AFTER_FRAME) break;
    }
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      // Fill byte before a marker.
      at += 1;
      continue;
    }
    // End of image, or the scan began: the header is over.
    if (marker === 0xd9 || marker === 0xda) break;
    if (JPEG_FRAME_MARKERS.has(marker)) {
      stored ??= { height: u16(bytes, at + 5), width: u16(bytes, at + 7) };
    }
    // Every segment carries its length (which counts itself) after the marker.
    const end = at + 2 + u16(bytes, at + 2);
    // EXIF is in an APP1 segment, as other data can be. It comes before the frame header as a rule,
    // but may follow it.
    if (marker === 0xe1 && !orientationRead && isExif(bytes, at + 4)) {
      const tiff = at + 4 + EXIF_SIGNATURE.length;
      orientation = exifOrientation(bytes, tiff, Math.min(end, bytes.length), as);
      orientationRead = as === "chromium" || orientation !== undefined;
    }
    at = end;
  }
  return stored && shownSize(stored, orientation);
}

/**
 * A JPEG's or PNG's type and size from its first bytes, without decoding it, as its EXIF
 * orientation shows it; `undefined` for anything else, a truncated header or an image without a
 * size.
 */
export function sniffImage(bytes: Uint8Array): SniffedImage | undefined {
  const size = PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
    ? { mimeType: "image/png" as const, size: pngSize(bytes) }
    : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      ? { mimeType: "image/jpeg" as const, size: jpegSize(bytes, "jsquash") }
      : undefined;
  if (size?.size === undefined || size.size.width <= 0 || size.size.height <= 0) return undefined;
  return { mimeType: size.mimeType, ...size.size };
}

/**
 * The size Chromium shows a JPEG or PNG at that {@link sniffImage} can read. The same but for a JPEG
 * whose EXIF is damaged, which the export's decoder turns and Chromium doesn't.
 */
export function chromiumSize(bytes: Uint8Array, image: SniffedImage): Size {
  return (image.mimeType === "image/jpeg" ? jpegSize(bytes, "chromium") : undefined) ?? image;
}

/**
 * Whether `bytes`, stored as an image of type `mimeType`, may be decoded: its header says it is
 * that type, with a size of at most {@link MAX_IMAGE_PIXELS} (S12). Checked before every decode of
 * an image from a site file, which may come from anyone.
 */
export function decodableImage(bytes: Uint8Array, mimeType: string): SniffedImage | undefined {
  const image = sniffImage(bytes);
  return image !== undefined &&
    image.mimeType === mimeType &&
    image.width * image.height <= MAX_IMAGE_PIXELS
    ? image
    : undefined;
}
