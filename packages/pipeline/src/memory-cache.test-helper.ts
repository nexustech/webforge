import type { ImageCache } from "./resources.js";

/** An image cache in memory, with the entries it holds for a test to count or take away. */
export function memoryCache() {
  const entries = new Map<string, Uint8Array>();
  const cache: ImageCache = {
    get: async (key) => entries.get(key),
    set: async (key, data) => {
      entries.set(key, data);
    },
  };
  return { cache, entries };
}
