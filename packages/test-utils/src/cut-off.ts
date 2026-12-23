/**
 * What of a toolbar is cut off (#2729): its content when wider than it (`scrollWidth` against
 * `clientWidth`), then the name of each control (`button`, `select`, `input`) past its left or
 * right edge. Empty when nothing is. A pixel's leeway each way: widths are fractional at some
 * interface zooms.
 *
 * For a story's play and for an E2E spec alike: the spec hands it to Playwright as
 * `locator.evaluate(cutOffIn)`, which sends its source to the page, so it uses nothing from outside
 * itself: no imports, no helpers, no constants of the module. Keep it that way.
 */
export function cutOffIn(bar: HTMLElement): string[] {
  const box = bar.getBoundingClientRect();
  const cut =
    bar.scrollWidth > bar.clientWidth + 1 ? [`${bar.scrollWidth} > ${bar.clientWidth}`] : [];
  for (const control of bar.querySelectorAll<HTMLElement>("button, select, input")) {
    const { left, right } = control.getBoundingClientRect();
    if (left < box.left - 1 || right > box.right + 1) {
      cut.push(control.getAttribute("aria-label") ?? control.tagName);
    }
  }
  return cut;
}
