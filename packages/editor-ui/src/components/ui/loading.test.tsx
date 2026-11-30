// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOADING_DELAY_MS, Loading, useShownAfterDelay } from "./loading.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Loading (#1745)", () => {
  it("keeps its status there, empty, until the one delay, then says what's going on", () => {
    vi.useFakeTimers();
    render(<Loading>Opening your site…</Loading>);

    // There from the start, so a screen reader hears the words when they come.
    expect(screen.getByRole("status").textContent).toBe("");
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));

    expect(screen.getByRole("status").textContent).toBe("Opening your site…");
    // The spinner spins only where motion is welcome, and is never read out.
    const spinner = screen.getByRole("status").querySelector("svg");
    expect(spinner?.getAttribute("aria-hidden")).toBe("true");
    expect(spinner?.getAttribute("class")).toContain("motion-safe:animate-spin");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("says nothing while it isn't busy, and empties as soon as the work ends", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Loading busy={false}>Opening your site…</Loading>);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole("status").textContent).toBe("");

    rerender(<Loading busy>Opening your site…</Loading>);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole("status").textContent).toBe("Opening your site…");

    rerender(<Loading busy={false}>Opening your site…</Loading>);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("draws how far it's got as a bar, beside the caller's words", () => {
    vi.useFakeTimers();
    render(<Loading count={{ done: 3, total: 20 }}>Adding 3 of 20 pictures…</Loading>);
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));

    // The words are one string, the count in it, never put together here (UI rules §9.5).
    expect(screen.getByRole("status").textContent).toBe("Adding 3 of 20 pictures…");
    const bar = screen.getByRole("progressbar", { name: "Adding 3 of 20 pictures…" });
    expect(bar.getAttribute("aria-valuenow")).toBe("3");
    expect(bar.getAttribute("aria-valuemax")).toBe("20");
  });
});

describe("useShownAfterDelay (#1745)", () => {
  it("shows work that's still going after the one delay, and stops at once when it ends", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ active }) => useShownAfterDelay(active), {
      initialProps: { active: true },
    });

    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS - 1));
    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(true);

    // In the same render as the work ends, not one later.
    rerender({ active: false });
    expect(result.current).toBe(false);
  });

  it("shows nothing for work that ends sooner", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ active }) => useShownAfterDelay(active), {
      initialProps: { active: true },
    });
    rerender({ active: false });
    act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));

    expect(result.current).toBe(false);
  });
});
