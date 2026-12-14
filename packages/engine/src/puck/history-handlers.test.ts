import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryCommandHandler } from "../canvas-engine.js";
import { runHistoryHandlers } from "./history-handlers.js";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("runHistoryHandlers (#2461)", () => {
  const failing: HistoryCommandHandler = () => {
    throw new Error("the first handler failed");
  };

  it("gives the command to the handlers after one that throws, and says they handled it", () => {
    const after = vi.fn<HistoryCommandHandler>(() => true);

    const handled = runHistoryHandlers([failing, after], "cancel");

    expect(after).toHaveBeenCalledWith("cancel");
    expect(handled).toBe(true);
  });

  it("says when none that returned handled it", () => {
    expect(runHistoryHandlers([failing, () => false], "undo")).toBe(false);
  });

  it("throws the error on a tick of its own, once all have run, never in place of the result", () => {
    const after = vi.fn<HistoryCommandHandler>(() => true);

    expect(() => runHistoryHandlers([failing, after], "redo")).not.toThrow();
    expect(after).toHaveBeenCalledOnce();
    expect(() => vi.advanceTimersToNextTimer()).toThrow("the first handler failed");
  });

  it("gives the command once to the handlers there when it came, not to one added meanwhile", () => {
    const handlers = new Set<HistoryCommandHandler>();
    const added = vi.fn<HistoryCommandHandler>(() => true);
    const ran: string[] = [];
    let resubscribed = false;
    // A handler that subscribes again as it runs, once, as one torn down and set up mid-command
    // would, and adds another.
    const resubscribing: HistoryCommandHandler = (command) => {
      ran.push(command);
      if (!resubscribed) {
        resubscribed = true;
        handlers.delete(resubscribing);
        handlers.add(resubscribing);
        handlers.add(added);
      }
      return true;
    };
    handlers.add(resubscribing);

    runHistoryHandlers(handlers, "undo");

    expect(ran).toEqual(["undo"]);
    expect(added).not.toHaveBeenCalled();
  });

  it("is true when any handler handles it, false when none does", () => {
    expect(runHistoryHandlers([() => false, () => true, () => false], "undo")).toBe(true);
    expect(runHistoryHandlers([() => false], "undo")).toBe(false);
    expect(runHistoryHandlers([], "undo")).toBe(false);
  });
});
