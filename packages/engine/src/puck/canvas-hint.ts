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
 * stays on one line where the page has room for it to its right, and otherwise wraps there, in two
 * lines at most, drawn only as far left as two lines need ({@link keepHintsOnPage}): inside the
 * page, and over its own place as far as it can be.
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
  max-width: var(--wf-hint-room, 100vw);
  padding: 0 calc(2px / var(--wf-zoom, 1));
  translate: calc(-1 * var(--wf-hint-shift, 0px)) -50%;
  font-size: max(1em, calc(11px / var(--wf-zoom, 1)));
  line-height: 1.3;
  background: var(--color-base-100);
  color: color-mix(in srgb, var(--color-base-content) 75%, var(--color-base-100));
  -webkit-text-fill-color: currentColor;
  white-space: normal;
  pointer-events: none;
}
`;

/**
 * Where hint `hint`'s text is drawn (#1826), in the frame's view: its `::after`, over its slot,
 * which a hint draws at 11 px on screen at least, larger than its slot at a low zoom (#1789). That
 * text has no box or text node of its own to read, so this takes the `::after`'s computed size,
 * which is what's laid out, at the font the page has now. Self-contained, so the E2E tests can run
 * it in the canvas as it is.
 */
export function drawnHintBox(hint: HTMLElement): {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
} {
  const slot = hint.getBoundingClientRect();
  const view = hint.ownerDocument.defaultView;
  if (view === null)
    return { left: slot.left, top: slot.top, right: slot.right, bottom: slot.bottom };
  const drawn = view.getComputedStyle(hint, "::after");
  const px = (value: string) => Number.parseFloat(value) || 0;
  // Its padding is inside its width already where the site's styles size boxes by their border.
  const padded = drawn.boxSizing === "border-box";
  const width = px(drawn.width) + (padded ? 0 : px(drawn.paddingLeft) + px(drawn.paddingRight));
  const height = px(drawn.height) + (padded ? 0 : px(drawn.paddingTop) + px(drawn.paddingBottom));
  // Drawn from the slot's left, moved left as `keepHintsOnPage` moves it, and centred on it.
  const left = slot.left - px(hint.style.getPropertyValue("--wf-hint-shift"));
  const middle = slot.top + slot.height / 2;
  return { left, top: middle - height / 2, right: left + width, bottom: middle + height / 2 };
}

/** The properties a hint's drawn text is moved left by, and wraps at, in the page's pixels. */
const SHIFT = "--wf-hint-shift";
const ROOM = "--wf-hint-room";

/**
 * Where a hint's text `width` wide, drawn from `left` on a page `page` wide, goes (#1789): as it is
 * where it fits to the page's right edge; otherwise wrapped at that edge, in two lines at most,
 * moved left (`shift`) only as far as two lines need, so it covers as little of its neighbours as
 * it can. All in the page's pixels; `undefined` where it needs neither.
 */
export function hintPlace(
  left: number,
  width: number,
  page: number,
): { readonly shift: number; readonly room: number } | undefined {
  const drawn = Math.min(width, page);
  const room = page - left;
  if (drawn <= room) return undefined;
  // A line of 60% of its width, as whole words leave some of each line empty: two lines hold it.
  const shift = Math.max(0, Math.ceil(drawn * TWO_LINES - room));
  return { shift, room: Math.floor(room + shift) };
}

/** The share of a hint's width each of its two lines gets, when it wraps. */
const TWO_LINES = 0.6;

/** Sets `property` on `hint` to `value` px, or removes it for `undefined`, if it changed. */
function setPx(hint: HTMLElement, property: string, value: number | undefined) {
  const next = value === undefined || value === 0 ? "" : `${value}px`;
  if (hint.style.getPropertyValue(property) === next) return;
  if (next === "") hint.style.removeProperty(property);
  else hint.style.setProperty(property, next);
}

/**
 * Keeps each canvas hint's drawn text inside the page (#1789), placed by {@link hintPlace}: one in
 * a narrow slot near the page's right edge, such as an empty phone number in the Footer's last
 * column, wraps there in two lines or fewer. Measured again as the canvas's content, its zoom
 * (`--wf-zoom` on the page's root) or its width changes, at most once a frame. Returns what stops
 * it.
 */
export function keepHintsOnPage(document: Document): () => void {
  const view = document.defaultView;
  const context = document.createElement("canvas").getContext("2d");
  if (view === null || context === null) return () => undefined;
  const root = document.documentElement;
  let frame = 0;
  const place = () => {
    frame = 0;
    const page = root.clientWidth;
    for (const hint of document.querySelectorAll<HTMLElement>(`[${CANVAS_HINT_ATTRIBUTE}]`)) {
      const drawn = view.getComputedStyle(hint, "::after");
      context.font = drawn.font;
      const width =
        context.measureText(hint.getAttribute(CANVAS_HINT_ATTRIBUTE) ?? "").width +
        (Number.parseFloat(drawn.paddingLeft) || 0) +
        (Number.parseFloat(drawn.paddingRight) || 0);
      const placed = hintPlace(hint.getBoundingClientRect().left, width, page);
      setPx(hint, SHIFT, placed?.shift);
      setPx(hint, ROOM, placed?.room);
    }
  };
  const later = () => {
    if (frame === 0) frame = view.requestAnimationFrame(place);
  };
  const content = new view.MutationObserver(later);
  content.observe(document.body, { subtree: true, childList: true, characterData: true });
  // The zoom, which sets the drawn text's size.
  const zoom = new view.MutationObserver(later);
  zoom.observe(root, { attributes: true, attributeFilter: ["style"] });
  const width = new view.ResizeObserver(later);
  width.observe(root);
  place();
  return () => {
    content.disconnect();
    zoom.disconnect();
    width.disconnect();
    if (frame !== 0) view.cancelAnimationFrame(frame);
  };
}
