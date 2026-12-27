// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeResizeObservers } from "../testing/resize-observers.test-helper.js";
import { type FitOptions, useFitLevel } from "./toolbar-fit.js";

/**
 * A toolbar fitted by {@link useFitLevel}, with a control showing each of `texts`, and its level
 * in `data-level`.
 */
function Toolbar({ texts, shown }: { readonly texts: readonly string[]; readonly shown?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const level = useFitLevel(ref, 2, { shown });
  return (
    <div ref={ref} role="toolbar" data-level={level}>
      {texts.map((text) => (
        <span key={text}>{text}</span>
      ))}
    </div>
  );
}

/** How many times a layout was read: each read of a toolbar's widths forces one. */
let reads = 0;
/** The toolbar's width, and its content's: what each read gives. */
const widths = { clientWidth: 100, scrollWidth: 100 };

/** Measures the toolbar as `widths` says, counting the reads, and fakes its ResizeObservers. */
function setUp() {
  reads = 0;
  widths.clientWidth = 100;
  widths.scrollWidth = 100;
  for (const property of ["clientWidth", "scrollWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, property, "get").mockImplementation(() => {
      reads++;
      return widths[property];
    });
  }
  return fakeResizeObservers();
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useFitLevel (#2488)", () => {
  it("doesn't measure again after a render that draws the same level", () => {
    setUp();
    const { rerender } = render(<Toolbar texts={["Zoom 100%"]} />);
    expect(reads).toBeGreaterThan(0);
    reads = 0;

    // As a parent's new state re-renders it: no control changes size.
    act(() => rerender(<Toolbar texts={["Zoom 100%"]} />));

    expect(reads).toBe(0);
  });

  it("measures again as one of its controls is resized", () => {
    const observers = setUp();
    const { getByText } = render(<Toolbar texts={["Home", "Desktop"]} />);
    reads = 0;

    observers.resize(getByText("Home"));

    expect(reads).toBeGreaterThan(0);
  });

  it("measures again when the toolbar itself is resized", () => {
    const observers = setUp();
    const { getByRole } = render(<Toolbar texts={["Home"]} />);
    reads = 0;

    observers.resize(getByRole("toolbar"));

    expect(reads).toBeGreaterThan(0);
  });

  it("watches a control added after it was drawn, measuring as it starts to", async () => {
    const observers = setUp();
    const { rerender, getByText } = render(<Toolbar texts={["Home"]} />);
    reads = 0;

    act(() => rerender(<Toolbar texts={["Home", "Our first post"]} />));
    // A MutationObserver's records arrive after the render's task.
    await act(async () => {
      await Promise.resolve();
    });

    expect(observers.watching(getByText("Our first post"))).toBe(true);
    expect(reads).toBeGreaterThan(0);
  });

  it("stops watching a control taken away", async () => {
    const observers = setUp();
    const { rerender, getByText } = render(<Toolbar texts={["Home", "Our first post"]} />);
    const post = getByText("Our first post");

    act(() => rerender(<Toolbar texts={["Home"]} />));
    await act(async () => {
      await Promise.resolve();
    });

    expect(observers.watching(post)).toBe(false);
  });

  it("fits in the render a new shown key comes with, before any resize is told of", () => {
    setUp();
    const { rerender, getByRole } = render(<Toolbar texts={["Home"]} shown="176" />);
    expect(getByRole("toolbar").dataset.level).toBe("0");
    // The page picker widened to a longer title: the content no longer fits.
    widths.scrollWidth = 130;

    act(() => rerender(<Toolbar texts={["Home"]} shown="206" />));

    // Folded in that render: as far as it goes, as these widths never change with the level.
    expect(getByRole("toolbar").dataset.level).not.toBe("0");
  });

  it("waits for a resize when the shown key is the same", () => {
    setUp();
    const { rerender, getByRole } = render(<Toolbar texts={["Home"]} shown="176" />);
    widths.scrollWidth = 130;

    act(() => rerender(<Toolbar texts={["Home"]} shown="176" />));

    expect(getByRole("toolbar").dataset.level).toBe("0");
  });
});

describe("useFitLevel with a measure of its own (#2514)", () => {
  /** A bar measured by `measure`, folding one thing. */
  function Bar({ measure }: { readonly measure: FitOptions["measure"] }) {
    const ref = useRef<HTMLDivElement>(null);
    const level = useFitLevel(ref, 1, { measure });
    return <div ref={ref} role="toolbar" data-level={level} />;
  }

  it("goes by it, not by the toolbar's own widths", () => {
    setUp();
    // The toolbar's own widths say it fits: something in it shrank.
    const { getByRole } = render(<Bar measure={() => ({ width: 100, content: 130 })} />);
    expect(getByRole("toolbar").dataset.level).toBe("1");
  });

  it("starts afresh as its layout changes: what one needed says nothing of the next", () => {
    const observers = setUp();
    const size = { width: 100, content: 200, layout: "wide" };
    const { getByRole } = render(<Bar measure={() => size} />);
    const bar = getByRole("toolbar");
    expect(bar.dataset.level).toBe("1");

    // Narrower, and needing less there: 90 px would never do for the 200 it needed.
    Object.assign(size, { width: 90, content: 80 });
    observers.resize(bar);
    expect(bar.dataset.level).toBe("1");
    size.layout = "narrow";
    observers.resize(bar);
    expect(bar.dataset.level).toBe("0");
  });
});
