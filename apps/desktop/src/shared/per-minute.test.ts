import { describe, expect, it } from "vitest";
import { createPerMinute } from "./per-minute.js";

/** A limiter on a clock the test moves. */
function limiterOf(limit: number) {
  let time = 0;
  return {
    limiter: createPerMinute(limit, () => time),
    at: (ms: number) => {
      time = ms;
    },
  };
}

describe("createPerMinute (#2314)", () => {
  it("takes up to its limit in a minute, each place freed 60 s after it was taken", () => {
    const { limiter, at } = limiterOf(3);
    expect([limiter.take(), limiter.take()]).toEqual([true, true]);
    at(30_000);
    expect([limiter.take(), limiter.take()]).toEqual([true, false]);

    at(59_999);
    expect(limiter.take()).toBe(false);
    // The two taken at 0 s are free; the one at 30 s isn't till 90 s.
    at(60_000);
    expect([limiter.take(), limiter.take(), limiter.take()]).toEqual([true, true, false]);
    at(90_000);
    expect(limiter.take()).toBe(true);
  });

  it("counts each key apart", () => {
    const { limiter } = limiterOf(1);
    expect(limiter.take("app:flush")).toBe(true);
    expect(limiter.take("app:flush")).toBe(false);
    expect(limiter.take("site:changed")).toBe(true);
    expect(limiter.full("site:changed")).toBe(true);
    expect(limiter.full("preview:opened")).toBe(false);
  });

  it("counts nothing when asked whether it's full, and always when told to count", () => {
    const { limiter, at } = limiterOf(2);
    expect([limiter.full("a"), limiter.full("a"), limiter.full("a")]).toEqual([
      false,
      false,
      false,
    ]);
    limiter.count("a");
    limiter.count("a");
    limiter.count("a");
    expect(limiter.full("a")).toBe(true);
    // All three counted: the minute frees them together.
    at(60_000);
    expect(limiter.full("a")).toBe(false);
  });

  it("counts at a time it's given, as well as now", () => {
    const { limiter, at } = limiterOf(1);
    at(30_000);
    limiter.count("a", 0);
    expect(limiter.take("b", 10_000)).toBe(true);
    // Counted at 0 s and 10 s: free again at 60 s and 70 s, not 90 s.
    at(60_000);
    expect(limiter.full("a")).toBe(false);
    expect(limiter.full("b")).toBe(true);
    at(70_000);
    expect(limiter.full("b")).toBe(false);
  });

  it("forgets a key, and frees it once its minute has passed", () => {
    const { limiter, at } = limiterOf(1);
    limiter.take("gone");
    limiter.forget("gone");
    expect(limiter.take("gone")).toBe(true);

    // A minute later the key is free again.
    at(60_000);
    expect(limiter.full("gone")).toBe(false);
    expect(limiter.take("gone")).toBe(true);
  });
});
