// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fakeResizeObservers } from "../testing/resize-observers.test-helper.js";
import { scrolledTo } from "../testing/scrolled-to.js";
import { measuredScrollers } from "../testing/scroller.test-helper.js";
import { atFoot, useKeepFoot } from "./keep-foot.js";

afterEach(cleanup);

/** Measures the test sets on the drawn element, as happy-dom lays nothing out. */
let size = { scrollHeight: 500, clientHeight: 200 };

/** The element the hook keeps at its foot; `Loading…` in its place until `ready`. */
function Kept({ ready = true }: { readonly ready?: boolean }) {
  const { ref, onScroll } = useKeepFoot<HTMLDivElement>();
  return ready ? <div data-testid="kept" ref={ref} onScroll={onScroll} /> : <p>Loading…</p>;
}

/** Gives the element the hook keeps measures, 200 px tall and holding 500, from its first drawing. */
function measured() {
  size = { scrollHeight: 500, clientHeight: 200 };
  measuredScrollers(
    (element) => element.dataset.testid === "kept",
    () => size,
  );
}

/** The element drawn 200 px tall, holding 500, scrolled to `scrollTop`. */
function drawn(scrollTop: number) {
  measured();
  const { getByTestId, rerender } = render(<Kept />);
  const shown = getByTestId("kept");
  // Scrolled, as the person leaves it.
  scrolledTo(shown, scrollTop);
  return {
    shown,
    /** React draws again with the element `height` tall, as when the box under it grows. */
    shrinkTo: (height: number) => {
      size.clientHeight = height;
      rerender(<Kept />);
    },
    /** React draws again with the element holding `height`, as a reply grows (#2663). */
    holding: (height: number) => {
      size.scrollHeight = height;
      rerender(<Kept />);
    },
  };
}

describe("atFoot (#2648, #2663)", () => {
  it("is at its foot within a few pixels, and not above them", () => {
    expect(atFoot({ scrollHeight: 500, scrollTop: 300, clientHeight: 200 })).toBe(true);
    expect(atFoot({ scrollHeight: 500, scrollTop: 299.5, clientHeight: 200 })).toBe(true);
    // A few pixels short, as at 125% interface text.
    expect(atFoot({ scrollHeight: 500, scrollTop: 296, clientHeight: 200 })).toBe(true);
    expect(atFoot({ scrollHeight: 500, scrollTop: 295, clientHeight: 200 })).toBe(false);
    expect(atFoot({ scrollHeight: 500, scrollTop: 250, clientHeight: 200 })).toBe(false);
    // Taller than what it holds, it's always at its foot.
    expect(atFoot({ scrollHeight: 150, scrollTop: 0, clientHeight: 200 })).toBe(true);
  });
});

describe("useKeepFoot (#2648)", () => {
  it("keeps the conversation at its foot as it gets shorter, when it was there", () => {
    const { shown, shrinkTo } = drawn(300);
    shrinkTo(120);
    expect(shown.scrollTop).toBe(380);
  });

  it("leaves it where it is when it was scrolled up", () => {
    const { shown, shrinkTo } = drawn(100);
    shrinkTo(120);
    expect(shown.scrollTop).toBe(100);
  });

  it("reads where it was scrolled to since it was last drawn", () => {
    const { shown, shrinkTo } = drawn(300);
    scrolledTo(shown, 100);
    shrinkTo(120);
    expect(shown.scrollTop).toBe(100);
  });
});

describe("useKeepFoot following a reply (#2663)", () => {
  it("keeps the conversation at its foot as a reply makes it hold more", () => {
    const { shown, holding } = drawn(300);
    holding(700);
    expect(shown.scrollTop).toBe(500);
    holding(900);
    expect(shown.scrollTop).toBe(700);
  });

  it("leaves the person's place alone as a reply grows, once they've scrolled up", () => {
    const { shown, holding } = drawn(300);
    scrolledTo(shown, 100);
    holding(700);
    holding(900);
    expect(shown.scrollTop).toBe(100);
  });

  it("follows again once the person scrolls back to its foot", () => {
    const { shown, holding } = drawn(100);
    holding(700);
    expect(shown.scrollTop).toBe(100);
    scrolledTo(shown, 500);
    holding(900);
    expect(shown.scrollTop).toBe(700);
  });

  it("doesn't move it when it's still at its foot", () => {
    const { shown, holding } = drawn(300);
    holding(502);
    expect(shown.scrollTop).toBe(300);
  });
});

describe("useKeepFoot drawn again (#2663)", () => {
  it("starts at its foot when first drawn holding more than fits, as the panel shown again is", () => {
    measured();
    const { getByTestId } = render(<Kept />);
    expect(getByTestId("kept").scrollTop).toBe(300);
  });

  it("starts at its foot when drawn after something else stood in its place", () => {
    measured();
    const { getByTestId, rerender } = render(<Kept ready={false} />);
    rerender(<Kept />);
    expect(getByTestId("kept").scrollTop).toBe(300);
  });
});

describe("useKeepFoot hidden and shown again (#2663)", () => {
  /**
   * The element drawn, scrolled to `scrollTop`, then hidden as its column collapses: it measures 0,
   * and the browser forgets where it was scrolled. A reply goes on being drawn while it's hidden.
   */
  function hiddenWhileReplying(scrollTop: number) {
    const observers = fakeResizeObservers();
    const { shown, holding } = drawn(scrollTop);
    size = { scrollHeight: 0, clientHeight: 0 };
    shown.scrollTop = 0;
    holding(0);
    holding(0);
    return {
      shown,
      holding,
      /** Shown again holding 900, with no drawing, as the column opens. */
      shownAgain: () => {
        size = { scrollHeight: 900, clientHeight: 200 };
        observers.resize(shown);
      },
    };
  }

  it("is at its foot when shown again, with no drawing, if it was there", () => {
    const { shown, shownAgain } = hiddenWhileReplying(300);
    shownAgain();
    expect(shown.scrollTop).toBe(700);
  });

  it("is where the person left it when shown again, and the next drawing leaves it there", () => {
    const { shown, holding, shownAgain } = hiddenWhileReplying(100);
    shownAgain();
    expect(shown.scrollTop).toBe(100);
    holding(1000);
    expect(shown.scrollTop).toBe(100);
  });

  it("stops watching the element once it isn't drawn", () => {
    const observers = fakeResizeObservers();
    measured();
    const { getByTestId, unmount } = render(<Kept />);
    const shown = getByTestId("kept");
    expect(observers.watching(shown)).toBe(true);
    unmount();
    expect(observers.watching(shown)).toBe(false);
  });
});
