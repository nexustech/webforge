import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sayWhileSlow } from "./say-while-slow.js";
import { mainForTest } from "./say-while-slow.test-helper.js";

const shown = vi.spyOn(toast, "loading").mockReturnValue("notice");
const gone = vi.spyOn(toast, "dismiss").mockReturnValue("notice");

beforeEach(() => {
  vi.useFakeTimers();
  shown.mockClear();
  gone.mockClear();
});
afterEach(() => vi.useRealTimers());

/** Work under way, and main's events. */
function working(options?: { asksFirst: boolean }) {
  const main = mainForTest();
  const work = Promise.withResolvers<string>();
  const done = sayWhileSlow(() => work.promise, "Saving…", main, options);
  return { main, work, done };
}

describe("sayWhileSlow (#3162)", () => {
  it("says nothing of quick work, and what's going on once it's slow, until it's over", async () => {
    const { main, work, done } = working();
    vi.advanceTimersByTime(LOADING_DELAY_MS - 1);
    expect(shown).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(shown).toHaveBeenCalledExactlyOnceWith("Saving…");
    work.resolve("saved");
    expect(await done).toBe("saved");
    expect(gone).toHaveBeenCalledExactlyOnceWith("notice");
    expect(main.listening()).toBe(0);
  });

  it("waits for the file to be chosen in main's Save dialog, however long that takes", () => {
    const { main } = working({ asksFirst: true });
    vi.advanceTimersByTime(60_000);
    expect(shown).not.toHaveBeenCalled();
    main.chosen();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    expect(shown).toHaveBeenCalledOnce();
  });

  it("goes while main asks about unsaved changes, and comes back once that's answered", () => {
    const { main } = working();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    main.askingUnsaved();
    expect(gone).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(shown).toHaveBeenCalledOnce();
    main.chosen();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    expect(shown).toHaveBeenCalledTimes(2);
  });

  it("goes when the work fails, which its caller says", async () => {
    const { main, work, done } = working();
    vi.advanceTimersByTime(LOADING_DELAY_MS);
    work.reject(new Error("full"));
    await expect(done).rejects.toThrow("full");
    expect(gone).toHaveBeenCalledOnce();
    expect(main.listening()).toBe(0);
  });
});
