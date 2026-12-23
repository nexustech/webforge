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

/**
 * Whether a JPEG segment's EXIF says the photo is shown a quarter turn from how it's stored (its
 * orientation is 5 to 8), so its width and height swap; not for an EXIF it can't read, and
 * `undefined` for a segment that isn't EXIF. Read from its first directory, which holds the
 * photo's own tags; nothing past the segment is read, whatever its offsets and counts claim. As
 * lenient as jSquash's reader, which turns the pixels: it doesn't check the tag's type or count.
 */
function quarterTurned(segment: Uint8Array): boolean | undefined {
  if (String.fromCharCode(...segment.subarray(0, 6)) !== "Exif\0\0") return undefined;
  const tiff = segment.subarray(6);
  const littleEndian = u16(tiff, 0) === 0x4949; // "II"; "MM" is big-endian.
  if (!littleEndian && u16(tiff, 0) !== 0x4d4d) return false;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  if (view.byteLength < 8 || view.getUint16(2, littleEndian) !== 42) return false;
  const directory = view.getUint32(4, littleEndian);
  if (directory + 2 > view.byteLength) return false;
  const count = view.getUint16(directory, littleEndian);
  for (let entry = 0; entry < count; entry += 1) {
    // Its tag (2 bytes), type (2), count (4) and value (4).
    const at = directory + 2 + entry * 12;
    if (at + 12 > view.byteLength) return false;
    if (view.getUint16(at, littleEndian) !== 0x0112) continue;
    const value = view.getUint16(at + 8, littleEndian);
    return value >= 5 && value <= 8;
  }
  return false;
}

/**
 * Width and height from a JPEG's first start-of-frame segment, as the photo is shown: a phone
 * stores one taken upright on its side, with an EXIF orientation that turns it (#2597), and a
 * quarter turn (5 to 8) swaps the two. The export's decoder turns the pixels the same way.
 */
function jpegSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  let at = 2;
  let stored: { width: number; height: number } | undefined;
  let turned: boolean | undefined;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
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
    // EXIF is in an APP1 segment, as other data can be: the first that is EXIF counts. It comes
    // before the frame header as a rule, but may follow it.
    if (marker === 0xe1) turned ??= quarterTurned(bytes.subarray(at + 4, end));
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
