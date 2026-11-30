import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "./index.js";
import { settleToasts, TOAST_REMOVAL_MS, toastsBefore, watchDrawnToasts } from "./testing.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Sonner's removal timers (#1477) started from now on: whether each has fired yet. */
function removalTimers(): { fired: boolean }[] {
  const timers: { fired: boolean }[] = [];
  const setTimer = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    callback: () => void,
    ms?: number,
    ...rest: unknown[]
  ) => {
    if (ms !== TOAST_REMOVAL_MS) return setTimer(callback, ms, ...rest);
    const timer = { fired: false };
    timers.push(timer);
    return setTimer(() => {
      timer.fired = true;
      callback();
    }, ms);
  }) as typeof setTimeout);
  return timers;
}

describe("settleToasts (#1487)", () => {
  it("waits out a closed toast's removal, which unmounting doesn't cancel (#1477)", async () => {
    const before = toastsBefore();
    render(<Toaster theme="light" />);
    let id: string | number = "";
    act(() => {
      id = toast("Saved a copy");
    });
    expect(await screen.findByText("Saved a copy")).toBeTruthy();
    const timers = removalTimers();
    act(() => {
      toast.dismiss(id);
    });
    await waitFor(() => expect(timers).toHaveLength(1));

    // The test's cleanup unmounts the Toaster, and the timer is still to fire: with the window
    // gone by then, the run failed on "window is not defined".
    cleanup();
    expect(timers[0]?.fired).toBe(false);

    await settleToasts(before);
    expect(timers[0]?.fired).toBe(true);
  });

  it("doesn't wait after a test that showed no toast", async () => {
    const before = toastsBefore();
    const timers = removalTimers();
    const wait = vi.spyOn(globalThis, "setTimeout");
    await settleToasts(before);
    expect(timers).toEqual([]);
    expect(wait).not.toHaveBeenCalled();
  });

  it("dismisses a toast left in the store, so the next test's Toaster doesn't show it", async () => {
    const before = toastsBefore();
    // Shown with no Toaster on screen: it waits in Sonner's store.
    toast("Left over from another test");
    await settleToasts(before, { wait: false });

    render(<Toaster theme="light" />);
    await act(async () => undefined);
    expect(screen.queryByText("Left over from another test")).toBeNull();
  });

  it("waits only after a test in which a Toaster drew a toast: one in the store alone has no timer", async () => {
    // Shown with no Toaster, as most tests' notices are: not drawn.
    const before = toastsBefore();
    const notDrawn = watchDrawnToasts();
    toast("Saved");
    expect(notDrawn()).toBe(false);
    await settleToasts(before, { wait: false });

    const drawn = watchDrawnToasts();
    render(<Toaster theme="light" />);
    act(() => {
      toast("Opened in your browser");
    });
    expect(await screen.findByText("Opened in your browser")).toBeTruthy();
    expect(drawn()).toBe(true);
  });
});
