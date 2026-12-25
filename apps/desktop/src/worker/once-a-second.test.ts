import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { atMostOnceASecond } from "./once-a-second.js";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("atMostOnceASecond (#2842)", () => {
  it("tells the first at once, then the first after each second, never one it held back", () => {
    const tell = vi.fn();
    const told = atMostOnceASecond(tell);

    // A call each 300 ms, from 0 to 2.7 s.
    for (let at = 0; at < 10; at++) {
      told(at * 300);
      vi.advanceTimersByTime(300);
    }
    vi.advanceTimersByTime(10_000);

    expect(tell.mock.calls).toEqual([[0], [1200], [2400]]);
  });
});
