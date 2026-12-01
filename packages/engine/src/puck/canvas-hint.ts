/**
 * The attribute that makes an element a hint on the canvas (1.17, #1789), holding its text: what to
 * fill in where, such as an empty Site Settings value. The app draws hints in the page; the export
 * never shows one.
 */
export const CANVAS_HINT_ATTRIBUTE = "data-wf-hint";

/**
 * A hint's styles in the canvas (#1789, UI rules §8.2 and §8.4): readable at any zoom, without
 * moving the page. The hint keeps its slot at the page's own text size, so the site is laid out
 * the same at every zoom, and its text is drawn over that slot at no less than 11 px on screen, on
 * the theme's surface, in its text colour at 75% as before (2.15b). At a low zoom the drawn text
 * is larger than its slot and may cover a little of what is next to it: it takes no clicks. It
 * wraps only past the page's width, so a hint stays on one line in the smallest window at Fit.
 */
export const CANVAS_HINT_CSS = `
[${CANVAS_HINT_ATTRIBUTE}] {
  position: relative;
  opacity: 1 !important;
  -webkit-text-fill-color: transparent;
}
[${CANVAS_HINT_ATTRIBUTE}]::after {
  content: attr(${CANVAS_HINT_ATTRIBUTE}) / "";
  position: absolute;
  z-index: 1;
  top: 50%;
  left: 0;
  width: max-content;
  max-width: 100vw;
  padding: 0 calc(2px / var(--wf-zoom, 1));
  translate: 0 -50%;
  font-size: max(1em, calc(11px / var(--wf-zoom, 1)));
  line-height: 1.3;
  background: var(--color-base-100);
  color: color-mix(in srgb, var(--color-base-content) 75%, var(--color-base-100));
  -webkit-text-fill-color: currentColor;
  white-space: normal;
  pointer-events: none;
}
`;
