import { createRecentlyUsed } from "./recently-used.js";
import type { ImageCache } from "./resources.js";

/**
 * An {@link ImageCache} in memory, holding at most `maxBytes` of encoded images: past that, those
 * used longest ago go first. Nothing is kept on disk, so a site's images never outlive it there
 * (R13d); the build worker keeps one while the site is open and drops it when the site closes
 * (R15). An image larger than `maxBytes` isn't kept.
 */
export function createMemoryImageCache(maxBytes: number): ImageCache & { readonly bytes: number } {
  const kept = createRecentlyUsed<Uint8Array>(maxBytes, (data) => data.byteLength);
  return {
    get bytes() {
      return kept.size;
    },
    get: async (key) => kept.get(key),
    set: async (key, data) => kept.set(key, data),
  };
}
