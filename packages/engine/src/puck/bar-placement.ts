import { canvasScroller, visibleSideways } from "./canvas-scroll.js";
import { oncePerTurn } from "./once-per-turn.js";
import { ACTIONS, COMPONENT, OUT_OF_VIEW_ATTRIBUTE } from "./puck-dom.js";
import { type Box, clipped, startInPage } from "./shown-box.js";

/** What {@link placeBar} places the selected element's bar by, all in the canvas's own pixels. */
export type BarPlacement = {
  /** The selected element's box. */
  readonly element: Box;
  /** The bar's size. */
  readonly bar: { readonly width: number; readonly height: number };
  /**
   * The part of the canvas's view that shows: the page, less what a sideways scroll of the canvas
   * around it hides (#1850).
   */
  readonly view: Box;
  /** The space kept between the bar and the element, or the view's edge. */
  readonly gap: number;
  /** The element's own text, line by line: read only when a place could cover it. */
  readonly ownText: () => readonly Box[];
  /** Its parent's other text, line by line: read only when a place could cover it. */
  readonly parentText: () => readonly Box[];
};

/** How much of `boxes` the box `bar` covers: the area of their overlaps. */
function covered(bar: Box, boxes: readonly Box[]): number {
  let area = 0;
  for (const box of boxes) {
    const width = Math.min(bar.right, box.right) - Math.max(bar.left, box.left);
    const height = Math.min(bar.bottom, box.bottom) - Math.max(bar.top, box.top);
    if (width > 0 && height > 0) area += width * height;
  }
  return area;
}

/**
 * Where the selected element's bar goes, its top-left corner in the view (#1177, the UX/UI
 * review's F5): off the element's own text where it can be, and inside the view. `null` for an
 * element wholly out of the view: its bar isn't shown, rather than docking over a section
 * someone can see and acting on one they can't.
 *
 * - **Above the element** when there's room, as it has always been, **otherwise below it**. Both
 *   start at the element's left edge.
 * - **Otherwise docked** to the view's top edge, then its bottom edge, at the element's left, then
 *   at its right: an element taller than the view, or one scrolled half out of it.
 * - The first of those that covers neither the element's text nor its parent's wins. Then the first
 *   that leaves the element's text clear, though it covers its parent's (a Button's bar over the
 *   Heading beside it, when nothing else fits). Then the one over the least of the element's text:
 *   a text taller than the view leaves nowhere else.
 */
export function placeBar({ element, bar, view, gap, ownText, parentText }: BarPlacement): {
  readonly left: number;
  readonly top: number;
} | null {
  if (element.bottom <= view.top || element.top >= view.bottom) return null;
  if (element.right <= view.left || element.left >= view.right) return null;
  // At the view's left edge when the bar is wider than the view, never past it (#1850).
  const clampX = (x: number) => Math.max(view.left, Math.min(x, view.right - bar.width));
  const atLeft = clampX(element.left);
  const atRight = clampX(element.right - bar.width);
  const above = element.top - gap - bar.height;
  const below = element.bottom + gap;
  const topEdge = view.top + Math.min(gap, Math.max(0, view.bottom - view.top - bar.height));
  const bottomEdge = Math.max(view.top, view.bottom - gap - bar.height);
  const places = [
    { left: atLeft, top: above },
    { left: atLeft, top: below },
    { left: atLeft, top: topEdge },
    { left: atRight, top: topEdge },
    { left: atLeft, top: bottomEdge },
    { left: atRight, top: bottomEdge },
  ].filter((place) => place.top >= view.top && place.top + bar.height <= view.bottom);
  const fallback = { left: atLeft, top: topEdge };
  if (places.length === 0) return fallback;

  const boxOf = (place: { left: number; top: number }): Box => ({
    left: place.left,
    top: place.top,
    right: place.left + bar.width,
    bottom: place.top + bar.height,
  });
  // Each text is read once, and only when a place needs it.
  let own: readonly Box[] | undefined;
  let parent: readonly Box[] | undefined;
  const overOwn = (box: Box) => {
    own ??= ownText();
    return covered(box, own);
  };
  const overParent = (box: Box) => {
    parent ??= parentText();
    return covered(box, parent);
  };

  let best = fallback;
  let bestOwn = Number.POSITIVE_INFINITY;
  let clearOfOwn: { left: number; top: number } | undefined;
  for (const place of places) {
    const box = boxOf(place);
    // Above or below the element, the bar can't be over its text.
    const ownArea = covered(box, [element]) > 0 ? overOwn(box) : 0;
    if (ownArea > 0) {
      if (ownArea < bestOwn) {
        best = place;
        bestOwn = ownArea;
      }
      continue;
    }
    if (overParent(box) === 0) return place;
    clearOfOwn ??= place;
  }
  return clearOfOwn ?? best;
}

/**
 * The lines of text in `root` as the canvas shows them, leaving out what's in `skip` (the selected
 * element, inside its parent): one box per line of each text, cut to `root`'s box. None for blank
 * text, nor for text no one sees: hidden, see-through (a Carousel's other slides), or outside
 * `root`'s box.
 */
export function textLines(root: Element, skip?: Element): Box[] {
  const doc = root.ownerDocument;
  const clip = root.getBoundingClientRect();
  const lines: Box[] = [];
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const range = doc.createRange();
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.textContent ?? "").trim() === "" || skip?.contains(node) === true) continue;
    const parent = node.parentElement;
    const seen =
      parent === null ||
      typeof parent.checkVisibility !== "function" ||
      parent.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    if (!seen) continue;
    range.selectNodeContents(node);
    for (const line of range.getClientRects()) {
      const part = clipped(line, clip);
      if (part !== undefined) lines.push(part);
    }
  }
  return lines;
}

/** `lines` moved by (`x`, `y`). */
function moved(lines: readonly Box[], x: number, y: number): Box[] {
  return lines.map((line) => ({
    left: line.left + x,
    top: line.top + y,
    right: line.right + x,
    bottom: line.bottom + y,
  }));
}

/** Space between the selected element's bar and the element, or the canvas's edge, on screen. */
const BAR_GAP = 4;

/**
 * Calls `listener` on each scroll in the editor's window `outer` of something holding the canvas's
 * `frame`: the canvas's own scroll around the frame, which moves the part of the page that shows
 * (#1850). Every panel's and list's scroll comes here too, and is passed over before anything is
 * measured. A scroll of an element doesn't bubble, so it is heard on the way down. Returns what
 * stops it; nothing without a frame.
 */
export function onFrameScrolled(
  outer: Window | null,
  frame: Element | null,
  listener: () => void,
): () => void {
  if (outer === null || frame === null) return () => undefined;
  const scrolled = (event: Event) => {
    const target = event.target as Node | null;
    if (typeof target?.contains === "function" && target.contains(frame)) listener();
  };
  outer.document.addEventListener("scroll", scrolled, { capture: true, passive: true });
  return () => outer.document.removeEventListener("scroll", scrolled, { capture: true });
}

/** What `bar`, `width` px wide in the view, is scaled by to stay the same size on screen. */
function scaleOf(bar: HTMLElement, width: number, view: Window): number {
  // From its laid-out width, unrounded: `offsetWidth`'s whole pixel would put a bar moved 1000 px
  // 5 px off (#1849).
  const laidOut = Number.parseFloat(view.getComputedStyle(bar).width);
  return width / (Number.isFinite(laidOut) && laidOut > 0 ? laidOut : bar.offsetWidth);
}

/**
 * Keeps a hovered element's name `chip` at the left of its element (`overlay`), or as far left of
 * that as ends it inside the page's right edge (#1667): the part of a picture at the edge of a
 * Gallery's Row can be narrower than its name. Puck keeps it above the element. Until it's placed
 * it reaches back from there (see the chrome's styles). Returns what stops it.
 */
export function keepChipInPage(chip: HTMLElement, overlay: Element): () => void {
  const doc = chip.ownerDocument;
  const view = doc.defaultView;
  if (view === null) return () => undefined;
  chip.style.width = "max-content";
  /** How far it's moved, in its own pixels. */
  let shift = 0;
  const place = () => {
    const now = chip.getBoundingClientRect();
    if (now.width === 0 || chip.offsetWidth === 0) return;
    const scale = scaleOf(chip, now.width, view);
    const start = startInPage(doc, overlay.getBoundingClientRect().left, now.width);
    const next = shift + (start - now.left) / scale;
    if (Math.abs(next - shift) <= 0.5) return;
    shift = next;
    chip.style.transform = `translate(${shift}px, 0px)`;
  };
  place();
  // Puck moves the overlay by its style; the name's size changes with *Show spacing on hover*.
  const moved = new view.MutationObserver(place);
  moved.observe(overlay, { attributes: true, attributeFilter: ["style"] });
  const resized =
    typeof view.ResizeObserver === "function" ? new view.ResizeObserver(place) : undefined;
  resized?.observe(chip);
  view.addEventListener("resize", place);
  return () => {
    moved.disconnect();
    resized?.disconnect();
    view.removeEventListener("resize", place);
    chip.style.transform = "";
    chip.style.width = "";
  };
}

/**
 * Places the selected element's `bar` with {@link placeBar} and keeps it there: as the canvas
 * scrolls or changes size, as Puck measures the element again (its `overlay`'s style) or moves its
 * own box around the bar (#3090), as the element's text changes (`wrapper`, Puck's wrapper around
 * it) and as the bar changes size (the format menu, while text is edited). Puck draws the bar above its element and keeps it in view by
 * sticking it inside the element, over its text; this moves it from there by a transform. It keeps
 * the bar no wider than the page, where it wraps (#1849). While a zoom shows the page wider than
 * the canvas, it keeps the bar inside the part the canvas shows and no wider than the narrowest
 * part a sideways scroll can show, so every button is in reach without a scroll (#1850). Returns
 * what stops it, putting the bar back.
 *
 * Cheap on every scroll: it measures without first taking its move away, places once for whatever
 * happened in a task (in a microtask, not at the next frame, which a window behind others doesn't
 * get), and keeps the texts' lines, in the page's coordinates, until the page changes.
 */
export function followPlacement(
  bar: HTMLElement,
  overlay: Element,
  wrapper: Element | null,
): () => void {
  const doc = bar.ownerDocument;
  const view = doc.defaultView;
  bar.style.transform = "";
  if (view === null) return () => undefined;
  // As wide as what it holds, up to its cap (in `place`): placed absolutely, it would shrink to
  // its narrow box otherwise, and wrap there (#1849).
  bar.style.width = "max-content";
  // The frame and Puck's canvas around it, in the editor's window (#1850). They belong to that
  // window, so `instanceof` against this realm fails.
  const frame = (view.frameElement ?? null) as HTMLElement | null;
  const outer = frame?.ownerDocument.defaultView ?? null;
  /** Puck's canvas around the frame, found again when Puck replaces it (#1826, PR 1874's review). */
  let canvas = frame === null ? null : canvasScroller(frame);
  /** Hears the canvas change size: moved to a new canvas with it. */
  let canvasResized: ResizeObserver | null = null;
  /** How far the bar is moved from where Puck puts it, in its own pixels. */
  let shift = { x: 0, y: 0 };
  /** The texts' lines in the page's coordinates, until the page changes. */
  let own: readonly Box[] | undefined;
  let parent: readonly Box[] | undefined;
  let stopped = false;
  /**
   * The narrowest the page has been at the frame's width now: with its scrollbar, once it has had
   * one (#1886). The bar's own width can bring a scrollbar to the page, and a cap from the page
   * without it would widen the bar to take the scrollbar away again: the bar flickered between two
   * widths at Fit beside the panels. A new width of the frame (another device) starts it afresh.
   */
  let narrowest = { frame: Number.NaN, page: Number.POSITIVE_INFINITY };
  const pageForCap = (page: number) => {
    const frameWidth = view.innerWidth;
    narrowest = {
      frame: frameWidth,
      page: Math.min(page, frameWidth === narrowest.frame ? narrowest.page : page),
    };
    return narrowest.page;
  };

  /** `read`'s lines in the page's coordinates, from those in the view. */
  const inPage = (read: () => readonly Box[]) => moved(read(), view.scrollX, view.scrollY);
  const inView = (lines: readonly Box[]) => moved(lines, -view.scrollX, -view.scrollY);

  const place = () => {
    if (stopped) return;
    const root = doc.documentElement;
    let now = bar.getBoundingClientRect();
    if (now.width === 0 || bar.offsetWidth === 0 || bar.offsetHeight === 0) return;
    // Turns the bar's pixels into the frame's.
    const scale = scaleOf(bar, now.width, view);
    // The part of the page the canvas shows across: all of it, unless a zoom shows the page wider
    // than the canvas (#1850).
    const page = root.clientWidth;
    if (frame !== null && canvas !== null && !canvas.isConnected) {
      canvas = canvasScroller(frame);
      canvasResized?.disconnect();
      if (canvas !== null) canvasResized?.observe(canvas);
    }
    const shown = frame === null ? null : visibleSideways(frame, canvas);
    const from = shown === null ? 0 : Math.max(0, shown.left);
    const to = shown === null ? page : Math.max(from, Math.min(page, shown.right));
    // No wider than that, less its gaps, so a wide bar wraps onto more rows (#1849). From the
    // narrowest part a sideways scroll can show, where the canvas's gutter shows at its ends, and
    // the zoom: never the scroll, nor what the bar holds, nor a scrollbar the bar brings (#1886),
    // so its rows keep still. Measured again once it's set: the bar's size observer skips its
    // first call, which may come after.
    const room = Math.min(pageForCap(page), shown === null ? page : shown.narrowest);
    const widest = Math.max(0, Math.floor(room / scale - 2 * BAR_GAP));
    if (Math.abs(widest - (Number.parseFloat(bar.style.maxWidth) || 0)) > 1) {
      bar.style.maxWidth = `${widest}px`;
      now = bar.getBoundingClientRect();
    }
    const natural = { left: now.left - shift.x * scale, top: now.top - shift.y * scale };
    const target = placeBar({
      element: overlay.getBoundingClientRect(),
      bar: { width: now.width, height: now.height },
      // Inside the scrollbars, and the part of the page that shows.
      view: { left: from, top: 0, right: to, bottom: root.clientHeight },
      gap: BAR_GAP * scale,
      ownText: () => {
        own ??= wrapper === null ? [] : inPage(() => textLines(wrapper));
        return inView(own);
      },
      parentText: () => {
        const around = wrapper?.parentElement?.closest(COMPONENT);
        parent ??=
          around === null || around === undefined || wrapper === null
            ? []
            : inPage(() => textLines(around, wrapper));
        return inView(parent);
      },
    });
    // Its place is beside its element, which may be over what's in view: not shown, but there, so
    // the keyboard's focus stays on it (#1667).
    bar.toggleAttribute(OUT_OF_VIEW_ATTRIBUTE, target === null);
    const next =
      target === null
        ? { x: 0, y: 0 }
        : { x: (target.left - natural.left) / scale, y: (target.top - natural.top) / scale };
    if (Math.abs(next.x - shift.x) <= 0.5 && Math.abs(next.y - shift.y) <= 0.5) return;
    const still = Math.abs(next.x) <= 0.5 && Math.abs(next.y) <= 0.5;
    shift = still ? { x: 0, y: 0 } : next;
    bar.style.transform = still ? "" : `translate(${next.x}px, ${next.y}px)`;
  };
  const schedule = oncePerTurn(place);
  /** The page changed: its texts' lines are read again when next needed. */
  const changed = () => {
    own = undefined;
    parent = undefined;
    schedule();
  };
  const ownChanged = () => {
    own = undefined;
    schedule();
  };

  schedule();
  view.addEventListener("scroll", schedule, { passive: true });
  view.addEventListener("resize", changed);
  // A box around the element scrolls (a Gallery's Row, #1667): the texts in it move in the page.
  // Its scroll doesn't bubble, so it's heard on the way down.
  const innerScrolled = (event: Event) => {
    const target = event.target as Node | null;
    if (target !== doc && wrapper !== null && target?.contains(wrapper) === true) changed();
  };
  doc.addEventListener("scroll", innerScrolled, { capture: true, passive: true });
  const observers: { disconnect(): void }[] = [];
  // Puck moves and sizes the element's overlay through its style as the page changes.
  const restyled = new view.MutationObserver(changed);
  restyled.observe(overlay, { attributes: true, attributeFilter: ["style"] });
  observers.push(restyled);
  // Puck moves its own box around the bar as well, by its style, when it finds the bar above the
  // view: after the bar was placed, so it's placed again, before the next paint (#3090). The bar's
  // own move is on the bar, inside that box, so it never starts this.
  const box = bar.closest(ACTIONS);
  if (box !== null) {
    const boxMoved = new view.MutationObserver(schedule);
    boxMoved.observe(box, { attributes: true, attributeFilter: ["style"] });
    observers.push(boxMoved);
  }
  if (wrapper !== null) {
    const retyped = new view.MutationObserver(ownChanged);
    retyped.observe(wrapper, { characterData: true, childList: true, subtree: true });
    observers.push(retyped);
  }
  // The canvas's scroll around the frame moves the part that shows (#1850). Several in a task
  // place once, as the frame's own do.
  const stopOuterScroll = onFrameScrolled(outer, frame, schedule);
  // The canvas changes width with the window and as panels open and close.
  if (canvas !== null && typeof outer?.ResizeObserver === "function") {
    canvasResized = new outer.ResizeObserver(schedule);
    canvasResized.observe(canvas);
    observers.push(canvasResized);
  }
  if (typeof view.ResizeObserver === "function") {
    // Its first call says only the size the bar has now.
    let first = true;
    const resized = new view.ResizeObserver(() => {
      if (first) first = false;
      else schedule();
    });
    resized.observe(bar);
    observers.push(resized);
  }
  return () => {
    stopped = true;
    view.removeEventListener("scroll", schedule);
    view.removeEventListener("resize", changed);
    doc.removeEventListener("scroll", innerScrolled, { capture: true });
    stopOuterScroll();
    for (const observer of observers) observer.disconnect();
    bar.removeAttribute(OUT_OF_VIEW_ATTRIBUTE);
    bar.style.transform = "";
    bar.style.width = "";
    bar.style.maxWidth = "";
  };
}
