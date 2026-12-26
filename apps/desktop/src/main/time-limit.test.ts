import { afterEach, describe, expect, it, vi } from "vitest";
import { startTimeLimit } from "./time-limit.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("startTimeLimit", () => {
  it("is over once its whole time has passed since it last started", () => {
    vi.useFakeTimers();
    const over = vi.fn();
    const limit = startTimeLimit(1_000, over);
    vi.advanceTimersByTime(999);
    limit.restart();
    vi.advanceTimersByTime(999);
    expect(over).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(over).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is never over while it's stopped, and can start again", () => {
    vi.useFakeTimers();
    const over = vi.fn();
    const limit = startTimeLimit(1_000, over);
    limit.stop();
    vi.advanceTimersByTime(10_000);
    expect(over).not.toHaveBeenCalled();
    limit.restart();
    vi.advanceTimersByTime(1_000);
    expect(over).toHaveBeenCalledOnce();
  });
});
