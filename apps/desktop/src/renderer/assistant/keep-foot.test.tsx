// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { measuredScrollers } from "../testing/scroller.test-helper.js";
import { atFoot, useKeepFoot } from "./keep-foot.js";

afterEach(cleanup);

/** Measures the test sets on the drawn element, as happy-dom lays nothing out. */
const size = { scrollHeight: 500, clientHeight: 200 };

/** An element the hook keeps at its foot. */
function Kept() {
  const { ref, onScroll } = useKeepFoot<HTMLDivElement>();
  return <div data-testid="kept" ref={ref} onScroll={onScroll} />;
}

/** Gives the element the hook keeps the measures in {@link size}, from its first drawing. */
function measured() {
  size.scrollHeight = 500;
  size.clientHeight = 200;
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
  // Scrolled, as the person leaves it: the browser says so.
  shown.scrollTop = scrollTop;
  fireEvent.scroll(shown);
  rerender(<Kept />);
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
    /** The person scrolls it to `top`. */
    scrollTo: (top: number) => {
      shown.scrollTop = top;
      fireEvent.scroll(shown);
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
    const { shown, shrinkTo, scrollTo } = drawn(300);
    scrollTo(100);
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
    const { shown, holding, scrollTo } = drawn(300);
    scrollTo(100);
    holding(700);
    holding(900);
    expect(shown.scrollTop).toBe(100);
  });

  it("follows again once the person scrolls back to its foot", () => {
    const { shown, holding, scrollTo } = drawn(100);
    holding(700);
    expect(shown.scrollTop).toBe(100);
    scrollTo(500);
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
  /** The panel: `Loading…` until `ready`, then the element the hook keeps. */
  function Panel({ ready }: { readonly ready: boolean }) {
    const { ref, onScroll } = useKeepFoot<HTMLDivElement>();
    return ready ? <div data-testid="kept" ref={ref} onScroll={onScroll} /> : <p>Loading…</p>;
  }

  it("starts at its foot when first drawn holding more than fits, as the panel shown again is", () => {
    measured();
    const { getByTestId } = render(<Panel ready />);
    expect(getByTestId("kept").scrollTop).toBe(300);
  });

  it("starts at its foot when drawn after something else stood in its place", () => {
    measured();
    const { getByTestId, rerender } = render(<Panel ready={false} />);
    rerender(<Panel ready />);
    expect(getByTestId("kept").scrollTop).toBe(300);
  });
});
