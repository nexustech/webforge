/** Values kept in memory by key, up to a size; see {@link createRecentlyUsed}. */
export type RecentlyUsed<V> = {
  /** The value under `key`, now the one used last. */
  get(key: string): V | undefined;
  /** Keeps `value` under `key`, in place of what was there. */
  set(key: string, value: V): void;
  clear(): void;
  /** The size of everything kept. */
  readonly size: number;
};

/**
 * Keeps values in memory while they come to at most `max`, each as large as `sizeOf` says: past
 * that, those used longest ago go first. A value larger than `max` isn't kept.
 */
export function createRecentlyUsed<V>(max: number, sizeOf: (value: V) => number): RecentlyUsed<V> {
  // A Map keeps insertion order: re-inserting on use makes its first key the least recently used.
  const entries = new Map<string, V>();
  let size = 0;
  const drop = (key: string) => {
    const value = entries.get(key);
    if (value === undefined) return;
    entries.delete(key);
    size -= sizeOf(value);
  };
  return {
    get size() {
      return size;
    },
    get(key) {
      const value = entries.get(key);
      if (value !== undefined) {
        entries.delete(key);
        entries.set(key, value);
      }
      return value;
    },
    set(key, value) {
      drop(key);
      if (sizeOf(value) > max) return;
      entries.set(key, value);
      size += sizeOf(value);
      for (const oldest of entries.keys()) {
        if (size <= max) break;
        drop(oldest);
      }
    },
    clear() {
      entries.clear();
      size = 0;
    },
  };
}
