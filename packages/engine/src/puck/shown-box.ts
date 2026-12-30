/** A box in the canvas's view, as `getBoundingClientRect` gives it. */
export type Box = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

/** The part of `box` inside `clip`, or none. */
export function clipped(box: Box, clip: Box): Box | undefined {
  const left = Math.max(box.left, clip.left);
  const top = Math.max(box.top, clip.top);
  const right = Math.min(box.right, clip.right);
  const bottom = Math.min(box.bottom, clip.bottom);
  return right > left && bottom > top ? { left, top, right, bottom } : undefined;
}

/** Whether a box whose `overflow` one way is this may scroll that way. */
export const scrolls = (overflow: string | undefined): boolean =>
  overflow === "auto" || overflow === "scroll";

/**
 * The boxes around `element` that scroll what's in them, the nearest first: a Gallery's Row, a
 * Table wider than its place, or one of the site's own components'. Never the page, whose own
 * scroll the canvas follows itself.
 */
export function scrollersAround(element: Element): HTMLElement[] {
  const { body, documentElement, defaultView } = element.ownerDocument;
  const found: HTMLElement[] = [];
  for (
    let each = element.parentElement;
    each !== null && each !== body && each !== documentElement;
    each = each.parentElement
  ) {
    const style = defaultView?.getComputedStyle(each);
    if (scrolls(style?.overflowX) || scrolls(style?.overflowY)) found.push(each);
  }
  return found;
}

/** Where `scroller` shows what's in it: inside its borders and its scroll bars. */
export function insideOf(scroller: HTMLElement): Box {
  const box = scroller.getBoundingClientRect();
  const left = box.left + scroller.clientLeft;
  const top = box.top + scroller.clientTop;
  return {
    left,
    top,
    right: left + scroller.clientWidth,
    bottom: top + scroller.clientHeight,
  };
}

/**
 * The part of `element`'s box that the boxes scrolling around it show, or null when they show none
 * of it (#1667). The element's outline is drawn over this part: over the whole
 * of a picture partly scrolled out of its row, it would lie on what's beside the row, and one past
 * the page's edge gives the page a sideways scroll bar.
 */
export function shownBox(element: Element): DOMRect | null {
  let shown: Box = element.getBoundingClientRect();
  for (const scroller of scrollersAround(element)) {
    const part = clipped(shown, insideOf(scroller));
    if (part === undefined) return null;
    shown = part;
  }
  return new DOMRect(shown.left, shown.top, shown.right - shown.left, shown.bottom - shown.top);
}
