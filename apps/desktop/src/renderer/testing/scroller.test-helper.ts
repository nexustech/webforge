import { fireEvent } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";

/** What {@link measuredScrollers} gives an element it measures: read each time it's asked. */
export type ScrollerSize = {
  /** How much it holds. */
  readonly scrollHeight: number;
  /** How tall it's drawn. */
  readonly clientHeight: number;
};

/**
 * Until the test ends, gives each element `which` picks the measures `size` reads for it, from the
 * moment it's drawn (#2663), as happy-dom lays nothing out: its `scrollTop` is kept between its top
 * and its foot, as a browser's is. Other elements measure 0, as in happy-dom, and keep any
 * `scrollTop` they're given. Call it in the test, not in a hook outside it.
 */
export function measuredScrollers(
  which: (element: HTMLElement) => boolean,
  size: (element: HTMLElement) => ScrollerSize,
): void {
  const tops = new WeakMap<HTMLElement, number>();
  /** How far `element` can be scrolled; past any value for one `which` doesn't pick. */
  const furthest = (element: HTMLElement) => {
    if (!which(element)) return Number.POSITIVE_INFINITY;
    const { scrollHeight, clientHeight } = size(element);
    return Math.max(0, scrollHeight - clientHeight);
  };
  const measure = (name: keyof ScrollerSize) =>
    vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(function (this: HTMLElement) {
      return which(this) ? size(this)[name] : 0;
    });
  const spies = [
    measure("scrollHeight"),
    measure("clientHeight"),
    vi.spyOn(HTMLElement.prototype, "scrollTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return Math.min(tops.get(this) ?? 0, furthest(this));
    }),
    vi.spyOn(HTMLElement.prototype, "scrollTop", "set").mockImplementation(function (
      this: HTMLElement,
      value: number,
    ) {
      tops.set(this, Math.max(0, Math.min(value, furthest(this))));
    }),
  ];
  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore();
  });
}

/** Scrolls `element` to `top` as the person does, and says so at once, as the browser would. */
export function scrolledTo(element: HTMLElement, top: number): void {
  element.scrollTop = top;
  fireEvent.scroll(element);
}
