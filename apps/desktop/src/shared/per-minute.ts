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
  /**
   * Counts one for `key` at `at` (now by default), whether or not it has room. `at` is never later
   * than now: a time to come would hold its place past its minute.
   */
  count(key?: string, at?: number): void;
  /** Counts one for `key` at `at` (now by default, never later) if it has room; whether it had. */
  take(key?: string, at?: number): boolean;
  /** Forgets everything counted for `key`. */
  forget(key?: string): void;
};

/**
 * At most `limit` a minute for each key, by `now` (milliseconds, `Date.now` unless a test sets
 * it). A key is pruned as it's read: one with nothing left in its minute is dropped then.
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
  /** Counts `at` on `times`, `key`'s minute as {@link recent} gave it. */
  const counting = (key: string, times: number[], at: number) => {
    times.push(at);
    counted.set(key, times);
  };
  return {
    full: (key = "") => recent(key, now()).length >= limit,
    count(key = "", at = now()) {
      counting(key, recent(key, at), at);
    },
    take(key = "", at = now()) {
      const times = recent(key, at);
      if (times.length >= limit) return false;
      counting(key, times, at);
      return true;
    },
    forget(key = "") {
      counted.delete(key);
    },
  };
}
