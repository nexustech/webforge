import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportLater, runEach, runEachAsync, throwAfter } from "./run-each.js";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("runEach (#2437, #2461)", () => {
  it("runs every item when the first throws, and returns the errors in order", () => {
    const ran: string[] = [];
    const errors = runEach(["a", "b", "c"], (item) => {
      ran.push(item);
      if (item !== "b") throw new Error(`${item} failed`);
    });

    expect(ran).toEqual(["a", "b", "c"]);
    expect(errors.map((error) => (error as Error).message)).toEqual(["a failed", "c failed"]);
  });

  it("returns no errors when none throws", () => {
    expect(runEach([1, 2], () => undefined)).toEqual([]);
  });
});

describe("runEachAsync (#2533)", () => {
  it("awaits every item in turn when the first rejects, and returns the errors in order", async () => {
    const ran: string[] = [];
    const errors = await runEachAsync(["a", "b", "c"], async (item) => {
      ran.push(`${item} started`);
      await Promise.resolve();
      ran.push(`${item} ended`);
      if (item !== "b") throw new Error(`${item} failed`);
    });

    expect(ran).toEqual(["a started", "a ended", "b started", "b ended", "c started", "c ended"]);
    expect(errors.map((error) => (error as Error).message)).toEqual(["a failed", "c failed"]);
  });

  it("collects a throw before a promise is returned, as a rejection is", async () => {
    const ran: number[] = [];
    const errors = await runEachAsync([1, 2], (item) => {
      ran.push(item);
      if (item === 1) throw new Error("thrown at once");
      return Promise.resolve();
    });

    expect(ran).toEqual([1, 2]);
    expect(errors.map((error) => (error as Error).message)).toEqual(["thrown at once"]);
  });

  it("returns no errors when none throws", async () => {
    expect(await runEachAsync([1, 2], async () => undefined)).toEqual([]);
  });
});

describe("throwAfter", () => {
  it("throws the first now, and the second on the next tick", () => {
    const [first, second] = [new Error("first"), new Error("second")];

    expect(() => throwAfter([first, second])).toThrow(first);
    expect(() => vi.advanceTimersToNextTimer()).toThrow(second);
  });

  it("throws nothing when there's nothing to throw", () => {
    expect(() => throwAfter([])).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hands the rest, and only the rest, to the caller's report (#2491)", () => {
    const [first, second, third] = [new Error("first"), new Error("second"), new Error("third")];
    const reportRest = vi.fn();

    expect(() => throwAfter([first, second, third], reportRest)).toThrow(first);

    expect(reportRest).toHaveBeenCalledExactlyOnceWith([second, third]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports nothing to the caller when only one threw", () => {
    const reportRest = vi.fn();

    expect(() => throwAfter([new Error("only")], reportRest)).toThrow("only");

    expect(reportRest).not.toHaveBeenCalled();
  });
});

describe("reportLater", () => {
  it("throws none now, and each on a tick of its own", () => {
    const [first, second] = [new Error("first"), new Error("second")];

    expect(() => reportLater([first, second])).not.toThrow();
    expect(() => vi.advanceTimersToNextTimer()).toThrow(first);
    expect(() => vi.advanceTimersToNextTimer()).toThrow(second);
  });
});
