import { afterEach, describe, expect, it, vi } from "vitest";
import { inTime } from "./in-time.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("inTime", () => {
  it("gives what the work gives, or its failure, leaving no timer", async () => {
    vi.useFakeTimers();
    expect(await inTime(1000, Promise.resolve("done"))).toBe("done");
    await expect(inTime(1000, Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects once the time is up, with the caller's own error if it gives one", async () => {
    vi.useFakeTimers();
    const never = new Promise<never>(() => undefined);
    const plain = expect(inTime(1000, never)).rejects.toThrow("Out of time");
    const own = expect(inTime(1000, never, () => new Error("Too slow"))).rejects.toThrow(
      "Too slow",
    );
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all([plain, own]);
  });
});
