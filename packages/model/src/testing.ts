import type { NodeDoc } from "./documents.js";
import { mediaIdSchema } from "./ids.js";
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
