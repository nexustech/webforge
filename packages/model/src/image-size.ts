import type { IMAGE_MIME_TYPES } from "./media.js";

/**
 * The most pixels an image may have (50 megapixels, e.g. 8660 × 5774). A small file can claim a
 * huge size, and decoding it for thumbnails and the export would exhaust memory: import refuses
 * such an image, and so does every decode of one that came in a site file (S12).
 */
export const MAX_IMAGE_PIXELS = 50_000_000;

/** An image's type and the size it's shown at, turned the way up it says, from its first bytes. */
export type SniffedImage = {
  readonly mimeType: (typeof IMAGE_MIME_TYPES)[number];
  readonly width: number;
  readonly height: number;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const u16 = (bytes: Uint8Array, at: number) => ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
const u32 = (bytes: Uint8Array, at: number) => u16(bytes, at) * 0x10000 + u16(bytes, at + 2);

/** Width and height from a PNG's IHDR chunk, which must come first. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  // Signature (8), chunk length (4), "IHDR" (4), then width and height.
  const ihdr = String.fromCharCode(...bytes.subarray(12, 16));
  return ihdr === "IHDR" ? { width: u32(bytes, 16), height: u32(bytes, 20) } : undefined;
}

/** Start-of-frame markers, which carry the size; C4 (DHT), C8 (JPG) and CC (DAC) are not. */
const JPEG_FRAME_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/** What an APP1 segment starts with when it holds EXIF: "Exif" and two zeros. */
const EXIF_SIGNATURE = [0x45, 0x78, 0x69, 0x66, 0, 0];

/**
 * Whether the EXIF in a JPEG segment's data, from `start` to `end`, says the photo is shown a
 * quarter turn from how it's stored (its orientation is 5 to 8), so its width and height swap;
 * `undefined` for a segment that isn't EXIF or gives no orientation, so a later one may. Read from
 * its first directory, which holds the photo's own tags; nothing past the segment is read, whatever
 * its offsets and counts claim. As lenient as jSquash's reader, which turns the pixels: it doesn't
 * check the tag's type or count. Read in place: a crafted file can hold millions of segments, and a
 * view of each would hold the app up for seconds.
 */
function quarterTurned(bytes: Uint8Array, start: number, end: number): boolean | undefined {
  const tiff = start + EXIF_SIGNATURE.length;
  if (tiff + 8 > end) return undefined;
  for (let index = 0; index < EXIF_SIGNATURE.length; index += 1) {
    if (bytes[start + index] !== EXIF_SIGNATURE[index]) return undefined;
  }
  const littleEndian = u16(bytes, tiff) === 0x4949; // "II"; "MM" is big-endian.
  if (!littleEndian && u16(bytes, tiff) !== 0x4d4d) return undefined;
  const short = (at: number) =>
    littleEndian ? (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) : u16(bytes, at);
  if (short(tiff + 2) !== 42) return undefined;
  const [high, low] = littleEndian ? [tiff + 6, tiff + 4] : [tiff + 4, tiff + 6];
  const directory = tiff + short(high) * 0x10000 + short(low);
  if (directory + 2 > end) return undefined;
  const count = short(directory);
  for (let entry = 0; entry < count; entry += 1) {
    // Its tag (2 bytes), type (2), count (4) and value (4).
    const at = directory + 2 + entry * 12;
    if (at + 12 > end) return undefined;
    if (short(at) !== 0x0112) continue;
    const value = short(at + 8);
    return value === 0 ? undefined : value >= 5 && value <= 8;
  }
  return undefined;
}

/**
 * How many segments (and fill bytes) are read after a JPEG's frame header, looking for its EXIF:
 * far more than a real photo has there, and few enough that a crafted file costs nothing.
 */
const MAX_READ_AFTER_FRAME = 64;

/**
 * Width and height from a JPEG's first start-of-frame segment, as the photo is shown: a phone
 * stores one taken upright on its side, with an EXIF orientation that turns it (#2597), and a
 * quarter turn (5 to 8) swaps the two. The export's decoder turns the pixels the same way.
 */
function jpegSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  let at = 2;
  let stored: { width: number; height: number } | undefined;
  let turned: boolean | undefined;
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
    // EXIF is in an APP1 segment, as other data can be: the first that gives an orientation
    // counts. It comes before the frame header as a rule, but may follow it.
    if (marker === 0xe1) turned ??= quarterTurned(bytes, at + 4, Math.min(end, bytes.length));
    at = end;
  }
  if (stored === undefined || turned !== true) return stored;
  return { width: stored.height, height: stored.width };
}

/**
 * A JPEG's or PNG's type and size from its first bytes, without decoding it, a JPEG's as its EXIF
 * orientation shows it; `undefined` for anything else, a truncated header or an image without a
 * size.
 */
export function sniffImage(bytes: Uint8Array): SniffedImage | undefined {
  const size = PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
    ? { mimeType: "image/png" as const, size: pngSize(bytes) }
    : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      ? { mimeType: "image/jpeg" as const, size: jpegSize(bytes) }
      : undefined;
  if (size?.size === undefined || size.size.width <= 0 || size.size.height <= 0) return undefined;
  return { mimeType: size.mimeType, ...size.size };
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
