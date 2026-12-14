// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ElementToolbarRow } from "./ElementToolbarRow.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The row's width and its content's, as each read gives them; happy-dom lays nothing out. */
function rowOf(widths: { clientWidth: number; scrollWidth: number }) {
  for (const property of ["clientWidth", "scrollWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, property, "get").mockImplementation(() => widths[property]);
  }
}

/** The row holding a toolbar for `nodeId`, keyed by it, as the selected element's toolbar is. */
const row = (nodeId: string) => (
  <ElementToolbarRow shown={`Footer|${nodeId}`}>
    <div key={nodeId}>A toolbar for {nodeId}</div>
  </ElementToolbarRow>
);

describe("ElementToolbarRow (#2488)", () => {
  it("fits another element's toolbar in the render that draws it, before any resize is told of", () => {
    const widths = { clientWidth: 300, scrollWidth: 300 };
    rowOf(widths);
    const { rerender } = render(row("header-1"));
    const toolbar = screen.getByRole("toolbar", { name: "Selected element" });
    expect(toolbar.dataset.compact).toBeUndefined();
    // The Footer's toolbar, selected next, is wider than the line.
    widths.scrollWidth = 420;

    act(() => rerender(row("footer-1")));

    // happy-dom's ResizeObserver never reports: only the render's own fit can have folded it.
    expect(toolbar.dataset.compact).toBe("");
  });
});
