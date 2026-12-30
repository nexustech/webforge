import { canvasZoom, frameZoom } from "./canvas-zoom.js";
import { elementOf } from "./puck-dom.js";
import { insideOf, scrollersAround } from "./shown-box.js";

/** The room kept above an element shown from outside the canvas, for its selection bar, on screen. */
export const ROOM_ABOVE = 48;
/** The room kept below it, on screen. */
export const ROOM_BELOW = 16;
/** The room kept on either side of it, on screen, when the canvas scrolls sideways (#1834). */
export const ROOM_BESIDE = 16;
/**
 * How often, and how many times, to look again for an element the canvas hasn't drawn yet (a
 * section just added, or one on a page just shown): about a second in all. On timers, not
 * animation frames, which a window behind others doesn't get.
 */
const RETRY_MS = 16;
const TRIES = 60;
/** How near the frame's zoom must be to a chosen one to be it: it's a ratio of two widths. */
const ZOOM_NEAR = 0.005;

/**
 * How far to scroll a view `height` tall to show a box from `top` to `bottom` (both measured from
 * the view's top), with `above` free over it for its selection bar and `below` under it: 0 when it
 * shows already. A box taller than the view shows its top.
 */
export function revealOffset(
  top: number,
  bottom: number,
  height: number,
  above: number,
  below: number,
): number {
  if (top < above) return top - above;
  if (bottom <= height - below) return 0;
  return Math.min(bottom - (height - below), top - above);
}

/**
 * {@link revealOffset}, or 0 when `hidden` asks to move only a box wholly out of the view and some
 * of it shows (#1834): a zoom leaves the view where it keeps it while the selection still shows.
 */
function offsetIf(
  hidden: boolean,
  start: number,
  end: number,
  size: number,
  before: number,
  after: number,
): number {
  return hidden && end > 0 && start < size ? 0 : revealOffset(start, end, size, before, after);
}

/**
 * Scrolls the boxes around `element` that scroll what's in them, a Gallery's Row among them, just
 * far enough to show it (#1667): never the page. One that shows already doesn't move, nor one that
 * fills the box from edge to edge, such as a row of a Table wider than its place. At once, however
 * smoothly the box scrolls for a visitor: what scrolls the page next measures where it ended.
 */
export function revealInScrollers(element: Element, hidden = false): void {
  for (const scroller of scrollersAround(element)) {
    const box = element.getBoundingClientRect();
    const view = insideOf(scroller);
    const along = (start: number, end: number, from: number, to: number) =>
      start <= from && end >= to ? 0 : offsetIf(hidden, start - from, end - from, to - from, 0, 0);
    const left = along(box.left, box.right, view.left, view.right);
    const top = along(box.top, box.bottom, view.top, view.bottom);
    if (left !== 0 || top !== 0) scroller.scrollBy({ left, top, behavior: "instant" });
  }
}

/**
 * Puck's canvas around `frame`: the nearest element that may scroll sideways, whether or not it
 * does now. Never one further out, which isn't the canvas.
 */
export function canvasScroller(frame: Element): HTMLElement | null {
  const view = frame.ownerDocument.defaultView;
  for (let each = frame.parentElement; each !== null; each = each.parentElement) {
    const overflow = view?.getComputedStyle(each).overflowX;
    if (overflow === "auto" || overflow === "scroll") return each;
  }
  return null;
}

/**
 * The canvas around `frame` while it scrolls sideways, as a zoom shows the page wider than it
 * (#1829). None at Fit, or when the page fits. `scroller` is the canvas, when it's known already.
 */
function sidewaysScroller(frame: Element, scroller = canvasScroller(frame)): HTMLElement | null {
  return scroller !== null && scroller.scrollWidth > scroller.clientWidth ? scroller : null;
}

/** The part of the page the canvas shows across, while it scrolls sideways (#1850). */
export type ShownAcross = {
  /**
   * Its left and right edges, in the page's own pixels from its left edge. Either may be past the
   * page's edge, where the canvas's gutter shows at an end of the scroll.
   */
  readonly left: number;
  readonly right: number;
  /**
   * The narrowest part of the page a sideways scroll can show, in the page's pixels: the canvas
   * less its wider gutter, at that end of the scroll. It doesn't change as the canvas scrolls.
   */
  readonly narrowest: number;
};

/** {@link ShownAcross} for `frame` in `scroller`, with the zoom it's measured at. */
function shownIn(frame: HTMLElement, scroller: HTMLElement): ShownAcross & { zoom: number } {
  const zoom = frameZoom(frame);
  const page = frame.getBoundingClientRect();
  const view = scroller.getBoundingClientRect().left + scroller.clientLeft;
  // The gutters before and after the page, on screen, from the scroll's start.
  const before = page.left - view + scroller.scrollLeft;
  const after = scroller.scrollWidth - before - page.width;
  return {
    zoom,
    left: (view - page.left) / zoom,
    right: (view + scroller.clientWidth - page.left) / zoom,
    narrowest: (scroller.clientWidth - Math.max(0, before, after)) / zoom,
  };
}

/**
 * The part of the page in `frame` that the canvas shows across, while a zoom shows the page wider
 * than the canvas (#1850): none at Fit, or when the page fits, where all of its width shows.
 * `canvas` is {@link canvasScroller}'s, when it's known already: saves looking for it on a scroll.
 */
export function visibleSideways(
  frame: HTMLElement,
  canvas = canvasScroller(frame),
): ShownAcross | null {
  const scroller = sidewaysScroller(frame, canvas);
  if (scroller === null) return null;
  const { left, right, narrowest } = shownIn(frame, scroller);
  return { left, right, narrowest };
}

/**
 * Scrolls the canvas sideways, if it scrolls, just far enough to show the part of the page from
 * `left` to `right` (in the page's own pixels, from the frame's left) with {@link ROOM_BESIDE} on
 * either side (#1834). A part wider than the canvas shows its left edge. With `hidden`, only a part
 * wholly out of view moves.
 */
export function revealSideways(
  frame: HTMLElement,
  left: number,
  right: number,
  hidden = false,
): void {
  const scroller = sidewaysScroller(frame);
  if (scroller === null) return;
  const shown = shownIn(frame, scroller);
  const offset = offsetIf(
    hidden,
    (left - shown.left) * shown.zoom,
    (right - shown.left) * shown.zoom,
    scroller.clientWidth,
    ROOM_BESIDE,
    ROOM_BESIDE,
  );
  if (offset !== 0) scroller.scrollBy(offset, 0);
}

/**
 * The canvas's scrolling (#1176): a page shown opens at its top, and an element selected from
 * outside the canvas (Site Check, Layers, Find, the breadcrumbs, an undo) or kept selected through
 * a zoom scrolls into view, down and sideways (#1834).
 */
export type CanvasScroll = {
  /** Shows the top of the page, which the canvas has just started showing. */
  toTop(): void;
  /**
   * Scrolls element `id` into view, clear of its selection bar, once the canvas has drawn the change
   * that selected it. After a chosen zoom to `zoom`, only once the canvas shows that zoom (#1843),
   * and only if none of it shows, and then just enough.
   */
  reveal(id: string, zoom?: number): void;
  /**
   * Shows element `id` in the boxes scrolling around it ({@link revealInScrollers}), once the
   * canvas has drawn the change that moved it there. The page stays where it is.
   */
  revealMoved(id: string): void;
  /** Forgets what was still to do: the canvas goes. */
  cancel(): void;
};

/** A new {@link CanvasScroll} for the canvas's document, `document` (none before Puck is ready). */
export function createCanvasScroll(document: () => Document | undefined): CanvasScroll {
  let shown: string | null = null;
  /** Whether {@link shown} moves only if none of it shows (after a zoom, #1834). */
  let onlyHidden = false;
  /** The zoom chosen, which the canvas is to show before {@link shown} is measured (#1843). */
  let zoomTo: number | null = null;
  /**
   * The window, timer and animation frame of the next look for {@link shown}, while the canvas
   * hasn't drawn it or doesn't show the zoom chosen yet.
   */
  let waiting: {
    readonly view: Window;
    readonly timer: number;
    readonly frame?: number;
  } | null = null;
  /** Counts the reveals asked for, so a first look still to come knows when it's been replaced. */
  let asked = 0;

  /** The window and timer of the look for an element moved ({@link CanvasScroll.revealMoved}). */
  let moving: { readonly view: Window; readonly timer: number } | null = null;

  const clearWaiting = () => {
    if (waiting === null) return;
    waiting.view.clearTimeout(waiting.timer);
    if (waiting.frame !== undefined) waiting.view.cancelAnimationFrame(waiting.frame);
    waiting = null;
  };

  const stopWaiting = () => {
    asked += 1;
    clearWaiting();
  };

  /** Shows {@link shown} if the canvas has drawn it, or looks again in a moment. */
  const show = (tries: number) => {
    waiting = null;
    const doc = document();
    const view = doc?.defaultView;
    if (shown === null || doc === undefined || view === null || view === undefined) return;
    const element = elementOf(doc, shown);
    if (element === undefined || element === null) {
      // A page just shown draws its elements a moment later; one that never comes is gone.
      if (tries < TRIES) {
        waiting = { view, timer: view.setTimeout(() => show(tries + 1), RETRY_MS) };
      } else {
        shown = null;
      }
      return;
    }
    shown = null;
    revealInScrollers(element, onlyHidden);
    const box = element.getBoundingClientRect();
    // The rooms are on screen; the canvas's own pixels are smaller when it is zoomed in.
    const zoom = canvasZoom(doc.documentElement);
    const offset = offsetIf(
      onlyHidden,
      box.top,
      box.bottom,
      view.innerHeight,
      ROOM_ABOVE / zoom,
      ROOM_BELOW / zoom,
    );
    if (offset !== 0) view.scrollBy(0, offset);
    // And sideways, while a zoom shows the page wider than the canvas (#1834). The frame belongs
    // to the editor window, so `instanceof` against this realm fails.
    const frame = view.frameElement as HTMLElement | null | undefined;
    if (frame !== null && frame !== undefined) {
      revealSideways(frame, box.left, box.right, onlyHidden);
    }
  };

  /**
   * Shows {@link shown} once the canvas shows the zoom chosen, {@link zoomTo}, and has drawn one
   * frame more for what that zoom moved (#1829's scroll, which keeps the middle). The zoom is drawn
   * in a render after the one that asked for it, so until then the canvas measures at the old zoom.
   * Looks anyway after about a second, for a zoom that never shows.
   */
  const whenZoomed = (tries: number) => {
    waiting = null;
    const view = document()?.defaultView;
    // The frame belongs to the editor window, so `instanceof` against this realm fails.
    const frame = view?.frameElement as HTMLElement | null | undefined;
    if (
      zoomTo === null ||
      view === null ||
      view === undefined ||
      frame === null ||
      frame === undefined
    ) {
      show(0);
      return;
    }
    if (Math.abs(frameZoom(frame) - zoomTo) > ZOOM_NEAR && tries < TRIES) {
      waiting = { view, timer: view.setTimeout(() => whenZoomed(tries + 1), RETRY_MS) };
      return;
    }
    zoomTo = null;
    // The next frame, or a moment, whichever comes first: a window behind others gets no frames.
    const next = () => {
      clearWaiting();
      show(0);
    };
    waiting = {
      view,
      timer: view.setTimeout(next, RETRY_MS),
      frame: view.requestAnimationFrame(next),
    };
  };

  return {
    toTop() {
      // An element of the page before is no longer there to show.
      stopWaiting();
      shown = null;
      document()?.defaultView?.scrollTo(0, 0);
    },
    reveal(id, zoom) {
      // A zoom before a selection from outside the canvas is drawn keeps that one's full reveal.
      const fullToCome = shown === id && !onlyHidden;
      stopWaiting();
      shown = id;
      onlyHidden = zoom !== undefined && !fullToCome;
      zoomTo = zoom ?? null;
      // The first look comes once the change that selected it is drawn: the app selects straight
      // after it changes the page (an undo that moves a section back and selects it), and React
      // draws that in a microtask queued before this one. Not at the next frame, which a window
      // behind others doesn't get.
      const look = asked;
      queueMicrotask(() => {
        if (look === asked) whenZoomed(0);
      });
    },
    revealMoved(id) {
      const view = document()?.defaultView;
      if (view === null || view === undefined) return;
      moving?.view.clearTimeout(moving.timer);
      const look = () => {
        moving = null;
        const doc = document();
        const element = doc === undefined ? null : elementOf(doc, id);
        if (element !== null && element !== undefined) revealInScrollers(element);
      };
      moving = { view, timer: view.setTimeout(look, RETRY_MS) };
    },
    cancel() {
      stopWaiting();
      moving?.view.clearTimeout(moving.timer);
      moving = null;
      shown = null;
    },
  };
}
