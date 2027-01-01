import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster, ToastsStayInStories, toast, UNTIL_CLOSED } from "./sonner.js";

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

describe("A notice behind another (#2873)", () => {
  const pass = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  const shown = (text: string) => screen.queryByText(text) !== null;
  /** Shows each, the last in front. */
  const showAll = (...each: (() => unknown)[]) => {
    render(<Toaster theme="light" />);
    for (const show of each) {
      act(() => void show());
      pass(0);
    }
  };
  const closeLinks = () => {
    act(() => void toast.dismiss("links"));
    // Sonner closes it on the next frame, then fades it out, each drawn before time goes on.
    pass(50);
    pass(250);
  };
  const links = () => toast("Deleted Section", { ...UNTIL_CLOSED, id: "links" });

  it("keeps its time while one that stays is in front, as the one that says a question is off does", () => {
    showAll(() => toast("Won't ask again", { duration: 16_000 }), links);
    pass(60_000);
    expect(shown("Won't ask again")).toBe(true);

    closeLinks();
    pass(15_000);
    expect(shown("Won't ask again")).toBe(true);
    pass(2000);
    expect(shown("Won't ask again")).toBe(false);
  });

  it("keeps a failure that takes a progress notice's place behind it", () => {
    showAll(() => toast.loading("Publishing…", { id: "publish" }), links);
    act(() => void toast.error("It couldn't be published.", { id: "publish" }));
    pass(60_000);
    expect(shown("It couldn't be published.")).toBe(true);

    closeLinks();
    pass(3000);
    expect(shown("It couldn't be published.")).toBe(true);
    pass(2000);
    expect(shown("It couldn't be published.")).toBe(false);
  });

  it("goes in its time behind one that goes by itself, as before", () => {
    showAll(
      () => toast("Deleted Heading", { duration: DURATION_MS }),
      () => toast("Deleted Button", { duration: DURATION_MS * 3 }),
    );
    pass(DURATION_MS + 1000);
    expect(shown("Deleted Heading")).toBe(false);
    expect(shown("Deleted Button")).toBe(true);
  });
});

describe("A story's toasts stay for its screenshot (#2553)", () => {
  /** Sonner's own time for a toast that sets none. */
  const SONNER_DEFAULT_MS = 4000;

  /** `toaster` drawn, and a toast that sets no time of its own; whether it's still there. */
  function showPlain(toaster: ReactNode) {
    render(toaster);
    act(() => {
      toast.error("The list couldn't be read.");
    });
    act(() => {
      vi.advanceTimersByTime(0);
    });
    return () => screen.queryByText("The list couldn't be read.") !== null;
  }

  it("goes after Sonner's 4 s in the app, which has no stories' context", () => {
    const shown = showPlain(<Toaster theme="dark" />);
    expect(shown()).toBe(true);

    act(() => {
      vi.advanceTimersByTime(SONNER_DEFAULT_MS + 1000);
    });

    expect(shown()).toBe(false);
  });

  it("stays in a story until it's closed", () => {
    const shown = showPlain(
      <ToastsStayInStories>
        <Toaster theme="dark" />
      </ToastsStayInStories>,
    );

    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(shown()).toBe(true);
  });

  it("keeps a time the Toaster is given, in a story too", () => {
    const shown = showPlain(
      <ToastsStayInStories>
        <Toaster theme="dark" duration={2000} />
      </ToastsStayInStories>,
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(shown()).toBe(false);
  });

  it("keeps a time the toast sets itself, in a story too", () => {
    render(
      <ToastsStayInStories>
        <Toaster theme="dark" />
      </ToastsStayInStories>,
    );
    act(() => {
      toast("Deleted Heading", { duration: 2000 });
    });
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(screen.queryByText("Deleted Heading")).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.queryByText("Deleted Heading")).toBeNull();
  });
});
