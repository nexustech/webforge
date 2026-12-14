// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFitLevel } from "./toolbar-fit.js";

/** A toolbar fitted by {@link useFitLevel}, with a control showing each of `texts`. */
function Toolbar({ texts }: { readonly texts: readonly string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useFitLevel(ref, 2);
  return (
    <div ref={ref} role="toolbar">
      {texts.map((text) => (
        <span key={text}>{text}</span>
      ))}
    </div>
  );
}

/** How many times a layout was read: each read of a toolbar's widths forces one. */
let reads = 0;
/** Each ResizeObserver made, with what it watches; happy-dom's never calls back. */
let observers: { readonly callback: ResizeObserverCallback; readonly targets: Set<Element> }[];

/** Tells the observers watching `target` that it was resized, as the browser would. */
function resize(target: Element) {
  act(() => {
    for (const { callback, targets } of observers) {
      if (targets.has(target)) callback([{ target } as ResizeObserverEntry], {} as ResizeObserver);
    }
  });
}

beforeEach(() => {
  reads = 0;
  observers = [];
  for (const property of ["clientWidth", "scrollWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, property, "get").mockImplementation(() => {
      reads++;
      return 100;
    });
  }
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly watching = {
        callback: (() => undefined) as ResizeObserverCallback,
        targets: new Set<Element>(),
      };
      constructor(callback: ResizeObserverCallback) {
        this.watching = { callback, targets: new Set() };
        observers.push(this.watching);
      }
      observe(target: Element) {
        this.watching.targets.add(target);
      }
      unobserve(target: Element) {
        this.watching.targets.delete(target);
      }
      disconnect() {
        this.watching.targets.clear();
      }
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useFitLevel (#2488)", () => {
  it("doesn't measure again after a render that draws the same level", () => {
    const { rerender } = render(<Toolbar texts={["Zoom 100%"]} />);
    expect(reads).toBeGreaterThan(0);
    reads = 0;

    // As a parent's new state re-renders it: no control changes size.
    act(() => rerender(<Toolbar texts={["Zoom 100%"]} />));

    expect(reads).toBe(0);
  });

  it("measures again as one of its controls is resized, as the page picker fitting a longer title", () => {
    const { getByText } = render(<Toolbar texts={["Home", "Desktop"]} />);
    reads = 0;

    resize(getByText("Home"));

    expect(reads).toBeGreaterThan(0);
  });

  it("watches a control added after it was drawn", async () => {
    const { rerender, getByText } = render(<Toolbar texts={["Home"]} />);

    act(() => rerender(<Toolbar texts={["Home", "Our first post"]} />));
    // A MutationObserver's records arrive after the render's task.
    await act(async () => {
      await Promise.resolve();
    });
    reads = 0;
    resize(getByText("Our first post"));

    expect(reads).toBeGreaterThan(0);
  });

  it("measures again when a control is taken away, as the room it leaves may fit the level below", async () => {
    const { rerender } = render(<Toolbar texts={["Home", "Our first post"]} />);
    reads = 0;

    act(() => rerender(<Toolbar texts={["Home"]} />));
    await act(async () => {
      await Promise.resolve();
    });

    expect(reads).toBeGreaterThan(0);
  });

  it("measures again when the toolbar itself is resized", () => {
    const { getByRole } = render(<Toolbar texts={["Home"]} />);
    reads = 0;

    resize(getByRole("toolbar"));

    expect(reads).toBeGreaterThan(0);
  });
});
