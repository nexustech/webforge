import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "./sonner.js";

// A notice holds while the keyboard's focus is in it, as it does under the pointer (#1807): Sonner,
// as patched (pnpm-workspace.yaml), expands its list while the focus is inside, which pauses every
// notice's timer, and collapses it once the focus leaves.

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Six seconds, as the editor's Undo notices last (`UNDO_TOAST_DURATION_MS`). */
const DURATION_MS = 6000;

/** The app's Toaster beside a button outside it, and a notice with Undo, for 6 s. */
function showNotice() {
  render(
    <>
      <button type="button">Outside</button>
      <Toaster theme="light" />
    </>,
  );
  act(() => {
    toast("Deleted Heading", {
      duration: DURATION_MS,
      action: { label: "Undo", onClick: vi.fn() },
    });
  });
  // Sonner adds a notice on its next tick.
  act(() => {
    vi.advanceTimersByTime(0);
  });
  const notice = () =>
    screen.queryByText("Deleted Heading")?.closest("[data-sonner-toast]") ?? null;
  return { notice, undo: screen.getByRole("button", { name: "Undo" }) };
}

describe("A notice under the keyboard's focus (#1807)", () => {
  it("stays past its time while the focus is on its button", () => {
    const { notice, undo } = showNotice();

    act(() => undo.focus());
    act(() => {
      vi.advanceTimersByTime(DURATION_MS * 2);
    });

    expect(notice()).not.toBeNull();
    expect(notice()?.getAttribute("data-expanded")).toBe("true");
  });

  it("collapses once the focus leaves, and goes within its time after", () => {
    const { notice, undo } = showNotice();
    act(() => undo.focus());
    act(() => {
      vi.advanceTimersByTime(DURATION_MS * 2);
    });

    act(() => screen.getByRole("button", { name: "Outside" }).focus());
    expect(notice()?.getAttribute("data-expanded")).toBe("false");
    act(() => {
      vi.advanceTimersByTime(DURATION_MS + 1000);
    });

    expect(notice()).toBeNull();
  });

  it("goes in its time when the focus never comes in, as before", () => {
    const { notice } = showNotice();

    act(() => {
      vi.advanceTimersByTime(DURATION_MS + 1000);
    });

    expect(notice()).toBeNull();
  });
});
