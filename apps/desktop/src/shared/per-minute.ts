/** A minute, in milliseconds. */
const MINUTE_MS = 60_000;

/**
 * A limit of so many a minute, counted for each key apart (#2314). The minute slides: each thing
 * counted takes a place for 60 s from when it was counted, and frees it then, not at the turn of
 * a clock's minute. The key is optional; without one, everything is counted together.
 */
export type PerMinute = {
  /** Whether `key` has had its limit in the last minute; counts nothing. */
  full(key?: string): boolean;
  /** Counts one for `key` now, whether or not it has room. */
  count(key?: string): void;
  /** Counts one for `key` now if it has room; whether it had. */
  take(key?: string): boolean;
  /** Forgets everything counted for `key`. */
  forget(key?: string): void;
};

/**
 * At most `limit` a minute for each key, by `now` (milliseconds, `Date.now` unless a test sets
 * it). A key with nothing left in its minute is dropped, so keys that come and go don't build up.
 */
export function createPerMinute(limit: number, now: () => number = Date.now): PerMinute {
  const counted = new Map<string, number[]>();
  /** `key`'s times in the minute up to `at`. */
  const recent = (key: string, at: number) => {
    const times = (counted.get(key) ?? []).filter((time) => at - time < MINUTE_MS);
    if (times.length === 0) counted.delete(key);
    else counted.set(key, times);
    return times;
  };
  const count = (key = "", at = now()) => {
    counted.set(key, [...recent(key, at), at]);
  };
  return {
    full: (key = "") => recent(key, now()).length >= limit,
    count: (key = "") => count(key),
    take(key = "") {
      const at = now();
      if (recent(key, at).length >= limit) return false;
      count(key, at);
      return true;
    },
    forget(key = "") {
      counted.delete(key);
    },
  };
}
