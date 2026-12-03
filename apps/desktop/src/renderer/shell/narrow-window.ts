/**
 * The window width below which the side columns take turns (#1166). At 960 × 600 with both open,
 * the canvas had 385 px and showed the page at 33%: its body text about 5 px tall. With one open
 * and the other a strip, the page is at 58%: its frame is 590 px against Desktop's 1024 px minimum
 * (PH2-18). Reaching 60% would narrow the Edit panel below #1007's width or take the canvas's
 * padding (#1166's acceptance).
 */
export const NARROW_WINDOW_PX = 1100;

/**
 * Whether the left column starts as its strip on a first open: in a narrow window, until the person
 * first changes the panels themselves. Their layout is the person's, not a site's: once they change
 * it (dragging, or a column's button), it's saved. With a saved layout, {@link sideToFold} folds a
 * column in a narrow window instead, never changing what's saved (#1742).
 */
export function startsLeftCollapsed(windowWidth: number, hasSavedLayout: boolean): boolean {
  return !hasSavedLayout && windowWidth < NARROW_WINDOW_PX;
}

/** A side column of the window. */
export type Side = "left" | "right";

/**
 * The side column to fold to its strip once `opened` has opened, if any: in a narrow window, the
 * other one, while it's open, so a column opening never takes the page under half its size
 * without the person choosing it (#1166). Dragging a column wider is that choice, and is left as
 * it is.
 */
export function sideToClose(
  windowWidth: number,
  opened: Side,
  otherOpen: boolean,
): Side | undefined {
  if (windowWidth >= NARROW_WINDOW_PX || !otherOpen) return undefined;
  return opened === "left" ? "right" : "left";
}

/**
 * The side column the window folds to its strip by itself, when it starts narrow or is made narrow
 * with both open (#1742): the left, as on a first open (#1166), as the right holds the Edit panel
 * for what's selected. The page then shows at half its size or more. It folds for the window, not
 * the person: the layout they saved isn't changed, and comes back when the window is wide again.
 */
export function sideToFold(
  windowWidth: number,
  open: Readonly<Record<Side, boolean>>,
): Side | undefined {
  return windowWidth < NARROW_WINDOW_PX && open.left && open.right ? "left" : undefined;
}

/**
 * How much wider than {@link NARROW_WINDOW_PX} a narrow window must be made to be wide again: a
 * window dragged back and forth across the line doesn't fold and open a column at every pixel.
 */
export const NARROW_LEEWAY_PX = 24;

/** Whether the window is narrow now, it having been narrow or not ({@link NARROW_LEEWAY_PX}). */
export function nextNarrow(wasNarrow: boolean, windowWidth: number): boolean {
  return windowWidth < NARROW_WINDOW_PX + (wasNarrow ? NARROW_LEEWAY_PX : 0);
}

/** The narrowest an open side column can be (ADR 0008). */
export const SIDE_MIN_PX = 200;

/**
 * The width a side column the window folds by itself opens at again (#1742): its width as it
 * folds, `measured`, or, where that's under {@link SIDE_MIN_PX}, the last it had open, `lastOpen`.
 * A column read as the window shrinks can measure less than it was: 112 px, read while the
 * interface text grew to 150%, and opened at that the library would fold it again. Undefined
 * when it has had no such width.
 */
export function foldedWidth(measured: number, lastOpen: number | undefined): number | undefined {
  return measured >= SIDE_MIN_PX ? measured : lastOpen;
}
