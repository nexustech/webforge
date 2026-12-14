// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFitLevel } from "./toolbar-fit.js";

/** A toolbar fitted by {@link useFitLevel}, showing `text`. */
function Toolbar({ text, other }: { readonly text: string; readonly other: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useFitLevel(ref, 2);
  // `other` re-renders it without changing what it shows, as a parent's new state would.
  return (
    <div ref={ref} data-other={other}>
      <span>{text}</span>
    </div>
  );
}

/** How many times a layout was read: each read of a toolbar's widths forces one. */
let reads = 0;

beforeEach(() => {
  reads = 0;
  for (const property of ["clientWidth", "scrollWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, property, "get").mockImplementation(() => {
      reads++;
      return 100;
    });
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useFitLevel (#2488)", () => {
  it("doesn't measure again after a render that leaves its content as it was", () => {
    const { rerender } = render(<Toolbar text="Zoom 100%" other={0} />);
    expect(reads).toBeGreaterThan(0);
    reads = 0;

    act(() => rerender(<Toolbar text="Zoom 100%" other={1} />));

    expect(reads).toBe(0);
  });

  it("measures again when its text changes, as a read-out grown longer", () => {
    const { rerender } = render(<Toolbar text="Zoom 100%" other={0} />);
    reads = 0;

    act(() => rerender(<Toolbar text="Zoom 1000%" other={0} />));

    expect(reads).toBeGreaterThan(0);
  });
});
