// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { atFoot, useKeepFoot } from "./keep-foot.js";

afterEach(cleanup);

/** Measures the test sets on the drawn element, as happy-dom lays nothing out. */
const size = { scrollHeight: 500, clientHeight: 200 };

/** Gives the element the measures in {@link size}. */
function measured(element: HTMLElement) {
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    get: () => size.scrollHeight,
  });
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    get: () => size.clientHeight,
  });
}

/** An element the hook keeps at its foot; `onDraw` is given a way to draw it again. */
function Kept({ onDraw }: { readonly onDraw: (draw: () => void) => void }) {
  const [, setDrawn] = useState(0);
  const { ref, onScroll } = useKeepFoot<HTMLDivElement>();
  onDraw(() => setDrawn((n) => n + 1));
  return <div data-testid="kept" ref={ref} onScroll={onScroll} />;
}

/** The element drawn 200 px tall, holding 500, scrolled to `scrollTop`. */
function drawn(scrollTop: number) {
  size.scrollHeight = 500;
  size.clientHeight = 200;
  const drawing = { again: () => {} };
  const { getByTestId } = render(
    <Kept
      onDraw={(again) => {
        drawing.again = again;
      }}
    />,
  );
  const shown = getByTestId("kept");
  measured(shown);
  // happy-dom keeps any scrollTop it's given: a browser's would be at most 300 here.
  shown.scrollTop = scrollTop;
  fireEvent.scroll(shown);
  return {
    shown,
    /** React draws again with the element `height` tall, as when the box under it grows. */
    shrinkTo: (height: number) =>
      act(() => {
        size.clientHeight = height;
        drawing.again();
      }),
  };
}

describe("atFoot (#2648)", () => {
  it("is at its foot within a pixel's rounding, and not above it", () => {
    expect(atFoot({ scrollHeight: 500, scrollTop: 300, clientHeight: 200 })).toBe(true);
    expect(atFoot({ scrollHeight: 500, scrollTop: 299.5, clientHeight: 200 })).toBe(true);
    expect(atFoot({ scrollHeight: 500, scrollTop: 250, clientHeight: 200 })).toBe(false);
    // Taller than what it holds, it's always at its foot.
    expect(atFoot({ scrollHeight: 150, scrollTop: 0, clientHeight: 200 })).toBe(true);
  });
});

describe("useKeepFoot (#2648)", () => {
  it("keeps the conversation at its foot as it gets shorter, when it was there", () => {
    const { shown, shrinkTo } = drawn(300);
    shrinkTo(120);
    expect(shown.scrollTop).toBe(500);
  });

  it("leaves it where it is when it was scrolled up", () => {
    const { shown, shrinkTo } = drawn(100);
    shrinkTo(120);
    expect(shown.scrollTop).toBe(100);
  });

  it("reads where it was scrolled to since it was last drawn", () => {
    const { shown, shrinkTo } = drawn(300);
    shown.scrollTop = 100;
    fireEvent.scroll(shown);
    shrinkTo(120);
    expect(shown.scrollTop).toBe(100);
  });

  it("doesn't move it when it holds more and isn't shorter, as a reply grows", () => {
    const { shown, shrinkTo } = drawn(300);
    size.scrollHeight = 700;
    shrinkTo(200);
    expect(shown.scrollTop).toBe(300);
  });
});
