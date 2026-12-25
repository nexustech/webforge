import { COMPONENT_CONTRACT, type StoredComponent, storedComponentSchema } from "./components.js";
import type { NodeDoc } from "./documents.js";
import { mediaIdSchema } from "./ids.js";
import { crc32 } from "./image-size.js";
import type { FileMeta, ImageMeta } from "./media.js";
import { createSite, type SiteDoc } from "./site-doc.js";

// Builders for tests' sites (#1980), at @webforge/model/testing: one way to make a test site, its
// elements and its Media, where each package's tests had their own. Plain functions, no Vitest, so
// a story or an E2E helper can take them too. Only tests may import this entry
// (dependency-cruiser's `model-testing-only-in-tests`), so the app never carries it. Model's own
// tests import it as `./testing.js`; @webforge/test-utils can't hold it, as it depends on model.

/**
 * A new site, "Bakery" in English, whose home page holds `home`; `changes` replace parts of it
 * after it's made (its `layout`, `theme`, `settings`, `media`…).
 */
export function testSite(home: readonly NodeDoc[] = [], changes: Partial<SiteDoc> = {}): SiteDoc {
  const site = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
    homeDoc: { root: { props: {} }, content: [...home] },
  });
  return { ...site, ...changes };
}

/** An element of `type` with the id `id` and `props`. */
export const testNode = (
  type: string,
  id: string,
  props: Readonly<Record<string, unknown>> = {},
): NodeDoc => ({ type, props: { id, ...props } });

/** A made-up SHA-256 in hex, 64 of `char`: a stored file's hash, for a test. */
export const testHash = (char = "a"): string => char.repeat(64);

/** An image in Media, 1200 × 800, with its alt text; `changes` replace parts of it. */
export function testImage(id: string, changes: Partial<ImageMeta> = {}): ImageMeta {
  return {
    id: mediaIdSchema.parse(id),
    kind: "image",
    hash: testHash("a"),
    name: id,
    fileName: `${id}.jpg`,
    mimeType: "image/jpeg",
    width: 1200,
    height: 800,
    alt: "Loaves on the counter",
    ...changes,
  };
}

/** A PDF in Media of `size` bytes; `changes` replace parts of it. */
export function testFile(id: string, size: number, changes: Partial<FileMeta> = {}): FileMeta {
  return {
    id: mediaIdSchema.parse(id),
    kind: "file",
    hash: testHash("b"),
    name: id,
    fileName: `${id}.pdf`,
    mimeType: "application/pdf",
    size,
    ...changes,
  };
}

/**
 * The start of a PNG claiming `width` × `height` pixels: its signature and IHDR chunk (8-bit
 * RGBA), then zeros to `length` bytes. Enough for its size to be read, not to be decoded; a test
 * that needs a broken header changes these bytes or writes its own, saying why (#2746).
 */
export function pngHeader(width: number, height: number, length = 33): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 6], 24);
  return bytes;
}

/** `bytes` with `inserted`, one after another, put in at `at`. */
function withInserted(bytes: Uint8Array, at: number, ...inserted: readonly Uint8Array[]) {
  const parts = [bytes.subarray(0, at), ...inserted, bytes.subarray(at)];
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let to = 0;
  for (const part of parts) {
    whole.set(part, to);
    to += part.length;
  }
  return whole;
}

/** How many bytes {@link withOrientation} puts in a JPEG, after its first two. */
export const EXIF_LENGTH = 36;

/**
 * `jpeg` saying it's shown at `orientation` (EXIF's 1 to 8), as a phone's photo does: an EXIF
 * segment with nothing else in it, put first. Its pixels stay as they are.
 */
export function withOrientation(
  jpeg: Uint8Array,
  orientation: number,
  littleEndian = false,
): Uint8Array {
  // The segment's marker and length, "Exif", then the EXIF itself.
  const segment = new Uint8Array(EXIF_LENGTH);
  segment.set([0xff, 0xe1, 0, EXIF_LENGTH - 2, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  segment.set(orientationExif(orientation, littleEndian), 10);
  return withInserted(jpeg, 2, segment);
}

/** EXIF saying only that an image is shown at `orientation`: TIFF's header and one entry. */
export function orientationExif(orientation: number, littleEndian = false): Uint8Array {
  const bytes = new Uint8Array(26);
  const tiff = new DataView(bytes.buffer);
  tiff.setUint16(0, littleEndian ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, littleEndian);
  tiff.setUint32(4, 8, littleEndian);
  tiff.setUint16(8, 1, littleEndian);
  // Orientation: one short.
  tiff.setUint16(10, 0x0112, littleEndian);
  tiff.setUint16(12, 3, littleEndian);
  tiff.setUint32(14, 1, littleEndian);
  tiff.setUint16(18, orientation, littleEndian);
  return bytes;
}

/**
 * One of a site's own components (C1, ADR 0028) for a test: an element named "Own" with a text
 * field, `descriptor` over its own, as a site's file keeps it. Checked as a file's is, so a test
 * never builds one no file could hold.
 */
export function testComponent(
  id: string,
  descriptor: Partial<StoredComponent["descriptor"]> = {},
): StoredComponent {
  return storedComponentSchema.parse({
    id,
    type: `custom:${id}`,
    source: "export default function Own() { return null; }",
    descriptor: {
      label: "Own",
      place: "element",
      fields: { text: { kind: "text", label: "Text" } },
      defaults: { text: "New" },
      ...descriptor,
    },
    contract: COMPONENT_CONTRACT,
    kept: false,
  });
}

/** A PNG chunk of `type` holding `data`: its length, its type, `data` and its checksum. */
export function pngChunk(type: string, data: Uint8Array = new Uint8Array()): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index += 1) chunk[4 + index] = type.charCodeAt(index);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length));
  return chunk;
}

/** Where a PNG's IHDR chunk, always its first, ends: its signature (8 bytes), then the chunk. */
export const PNG_HEADER_END = 33;

/** `png` with `chunks` put straight after its header, before its image data. */
export const withPngChunks = (png: Uint8Array, ...chunks: readonly Uint8Array[]) =>
  withInserted(png, PNG_HEADER_END, ...chunks);

/** `png` saying it's shown at `orientation` (EXIF's 1 to 8); its pixels stay as they are (#2792). */
export const withPngOrientation = (png: Uint8Array, orientation: number, littleEndian = false) =>
  withPngChunks(png, pngChunk("eXIf", orientationExif(orientation, littleEndian)));
