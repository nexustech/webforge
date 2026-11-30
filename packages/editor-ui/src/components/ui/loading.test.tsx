// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOADING_DELAY_MS, Loading, useShownAfterDelay } from "./loading.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Loading (#1745)", () => {
  it("says what's going on as a status, with a still spinner beside it", () => {
    render(<Loading>Opening your site…</Loading>);

    expect(screen.getByRole("status").textContent).toBe("Opening your site…");
    // The spinner spins only where motion is welcome, and is never read out.
    const spinner = screen.getByRole("status").querySelector("svg");
    expect(spinner?.getAttribute("aria-hidden")).toBe("true");
    expect(spinner?.getAttribute("class")).toContain("motion-safe:animate-spin");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("draws how far it's got as a bar and in words, where the count is known", () => {
    render(<Loading count={{ done: 3, total: 20 }}>Adding pictures…</Loading>);

    expect(screen.getByRole("status").textContent).toBe("Adding pictures… 3 of 20");
    const bar = screen.getByRole("progressbar", { name: "Adding pictures…" });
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
