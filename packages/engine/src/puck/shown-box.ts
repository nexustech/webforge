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

/** As far as anything reaches: the room of an element no box scrolls around. */
const EVERYWHERE: Box = {
  left: Number.NEGATIVE_INFINITY,
  top: Number.NEGATIVE_INFINITY,
  right: Number.POSITIVE_INFINITY,
  bottom: Number.POSITIVE_INFINITY,
};

/** Where the boxes scrolling around `element` show what's in them all, or none. */
export function shownRoom(element: Element): Box | undefined {
  let room: Box | undefined = EVERYWHERE;
  for (const scroller of scrollersAround(element)) {
    if (room !== undefined) room = clipped(room, insideOf(scroller));
  }
  return room;
}

/**
 * Where something `width` px wide that starts at `left` in the view starts instead, to end inside
 * the page's right edge (#1667): past it, it would give the page a sideways scroll.
 */
export function startInPage(document: Document, left: number, width: number): number {
  return Math.max(0, Math.min(left, document.documentElement.clientWidth - width));
}

/**
 * The part of `element`'s box that the boxes scrolling around it show, or null when they show none
 * of it (#1667). The element's outline is drawn over this part: over the whole
 * of a picture partly scrolled out of its row, it would lie on what's beside the row, and one past
 * the page's edge gives the page a sideways scroll bar.
 */
export function shownBox(element: Element): DOMRect | null {
  const box = element.getBoundingClientRect();
  const room = shownRoom(element);
  // As it is, though it has no size.
  if (room === EVERYWHERE) return box;
  const shown = room === undefined ? undefined : clipped(box, room);
  if (shown === undefined) return null;
  return new DOMRect(shown.left, shown.top, shown.right - shown.left, shown.bottom - shown.top);
}
