/** What a {@link measuredScroller} measures: read each time it's asked, so a test can change it. */
export type ScrollerSize = {
  /** How much it holds. */
  readonly scrollHeight: () => number;
  /** How tall it's drawn. */
  readonly clientHeight: () => number;
};

/**
 * Gives `element` the measures of a scrolling element drawn and filled as `size` says, as happy-dom
 * lays nothing out: its `scrollTop` is kept between its top and its foot, as a browser's is, where
 * happy-dom's keeps any it's given.
 */
export function measuredScroller(element: HTMLElement, size: ScrollerSize): void {
  const furthest = () => Math.max(0, size.scrollHeight() - size.clientHeight());
  let top = 0;
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    get: () => Math.min(top, furthest()),
    set: (value: number) => {
      top = Math.max(0, Math.min(value, furthest()));
    },
  });
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    get: size.scrollHeight,
  });
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    get: size.clientHeight,
  });
}
