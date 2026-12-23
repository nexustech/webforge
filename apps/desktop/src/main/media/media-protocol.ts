import { decodableImage, IMAGE_MIME_TYPES } from "@webforge/model";
import type { StoredBlob } from "@webforge/storage";

/** How many thumbnails stay in memory; a site's Media panel rarely shows more. */
const THUMBNAIL_CACHE_SIZE = 300;

type ImageMime = (typeof IMAGE_MIME_TYPES)[number];

const isImageMime = (mime: string): mime is ImageMime =>
  (IMAGE_MIME_TYPES as readonly string[]).includes(mime);

/** Options of {@link createMediaResponder}. */
export type MediaResponderOptions = {
  /** A Media file of the open site by hash (`ProjectSession.readMedia`). */
  readonly readMedia: (hash: string) => Promise<StoredBlob | undefined>;
  /** Makes the WebP preview of an image in the worker; `undefined` if it couldn't. */
  readonly makeThumbnail: (
    data: Uint8Array,
    mimeType: ImageMime,
  ) => Promise<Uint8Array | undefined>;
  readonly cacheSize?: number;
};

const notFound = () => new Response(null, { status: 404 });

/** Answers the `webforge-media:` scheme, and makes thumbnails before they're asked for. */
export type MediaResponder = ((url: string) => Promise<Response>) & {
  /**
   * Makes the thumbnails of `hashes` that aren't made yet, one at a time and in their order, in
   * the background (#1682): kept with the others, so the editor's own requests find them made. One
   * the editor asks for meanwhile waits for one at most. Before each, it waits for `whenFree`;
   * once `signal` aborts, it makes no more.
   */
  prepare(
    hashes: readonly string[],
    options: { readonly signal: AbortSignal; readonly whenFree: () => Promise<void> },
  ): Promise<void>;
};

function image(data: Uint8Array, type: string): Response {
  // The bytes as they are, not a copy: copying a 50 MB original for every request held up the
  // main thread (R13b). They come from SQLite or the thumbnail worker, never from shared memory.
  return new Response(data as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": type,
      // The URL names the bytes by their hash, so they never change.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      // Readable in CORS mode, as the fonts are: Theme Studio draws a thumbnail on a canvas to read
      // its colours (2.3b, PG-2), and the editor's page is a file: one, whose origin is `null`.
      // Only the app's own pages reach the scheme, and they show these images anyway.
      "Access-Control-Allow-Origin": "*",
    },
  });
}

/**
 * Answers `webforge-media://thumbnail/<hash>` and `webforge-media://original/<hash>` (1.16), the
 * only way the editor shows Media images: never by file path, and only images of the open site
 * (never its documents). Thumbnails are made once per image and kept in memory, never on disk.
 */
export function createMediaResponder(options: MediaResponderOptions): MediaResponder {
  const cacheSize = options.cacheSize ?? THUMBNAIL_CACHE_SIZE;
  /** Most recently used last; the same bytes make the same thumbnail, so the hash is the key. */
  const thumbnails = new Map<string, Promise<Uint8Array | undefined>>();
  /**
   * Images never decoded (S12), by hash: larger than 50 megapixels, or not what they're stored
   * as. Checked from their first bytes, so neither the thumbnail worker nor the canvas's own
   * decoder gets them: the canvas shows its missing-image placeholder instead.
   */
  const refused = new Set<string>();
  const decodable = (hash: string, data: Uint8Array, mimeType: ImageMime) => {
    if (refused.has(hash)) return false;
    if (decodableImage(data, mimeType) !== undefined) return true;
    refused.add(hash);
    return false;
  };

  const thumbnailOf = (hash: string, data: Uint8Array, mimeType: ImageMime) => {
    let made = thumbnails.get(hash);
    if (made === undefined) {
      made = options.makeThumbnail(data, mimeType);
      // A failure isn't kept: the next request tries again.
      void made.then((thumbnail) => {
        if (thumbnail === undefined) thumbnails.delete(hash);
      });
    }
    thumbnails.delete(hash);
    thumbnails.set(hash, made);
    for (const oldest of thumbnails.keys()) {
      if (thumbnails.size <= cacheSize) break;
      thumbnails.delete(oldest);
    }
    return made;
  };

  /** An image of the open site's that may be decoded, by hash; `undefined` for anything else. */
  const imageOf = async (hash: string) => {
    let blob: StoredBlob | undefined;
    try {
      blob = await options.readMedia(hash);
    } catch {
      // The site closed or its file failed underneath: the image just doesn't show.
      return undefined;
    }
    if (blob === undefined || !isImageMime(blob.mime) || !decodable(hash, blob.data, blob.mime)) {
      return undefined;
    }
    return { data: blob.data, mime: blob.mime };
  };

  const respond = async (url: string): Promise<Response> => {
    const match = /^webforge-media:\/\/(thumbnail|original)\/([0-9a-f]{64})$/.exec(url);
    const [, kind, hash] = match ?? [];
    if (kind === undefined || hash === undefined) {
      return notFound();
    }
    const found = await imageOf(hash);
    if (found === undefined) {
      return notFound();
    }
    if (kind === "original") {
      return image(found.data, found.mime);
    }
    const thumbnail = await thumbnailOf(hash, found.data, found.mime);
    return thumbnail === undefined ? notFound() : image(thumbnail, "image/webp");
  };

  const prepare: MediaResponder["prepare"] = async (hashes, { signal, whenFree }) => {
    // No more than the cache keeps, or the last would push the first out.
    for (const hash of hashes.slice(0, cacheSize)) {
      if (signal.aborted) return;
      if (thumbnails.has(hash) || refused.has(hash)) continue;
      await whenFree();
      if (signal.aborted) return;
      const found = await imageOf(hash);
      if (found !== undefined) await thumbnailOf(hash, found.data, found.mime);
    }
  };

  return Object.assign(respond, { prepare });
}
