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

/** How wide a collapsed side column stays: a strip of its panels' icons (UX-13). */
export const STRIP_PX = 36;

/**
 * A side column narrower than this is folded: halfway between its strip and the narrowest it can
 * be open, where the panels' library snaps it to one or the other.
 */
export const COLLAPSED_BELOW_PX = (STRIP_PX + SIDE_MIN_PX) / 2;

/** A side column's default width, which fits the Edit panel's fields (#1007). */
export const SIDE_DEFAULT_WIDTH = "300px";

/**
 * The width a side column the window folds by itself opens at again (#1742): the last it had open,
 * `lastOpen`, or, where it has had none, its width as it folds, `measured`, if that's
 * {@link SIDE_MIN_PX} or more. A column read as the window shrinks can measure less than it was:
 * 112 px, read while the interface text grew to 150%, and opened at that the library would fold it
 * again. Undefined when it has had no such width.
 */
export function foldedWidth(measured: number, lastOpen: number | undefined): number | undefined {
  return lastOpen ?? (measured >= SIDE_MIN_PX ? measured : undefined);
}

/** A side column, as the panels' library's handle on one lets {@link ColumnFolds} use it. */
export interface SideColumn {
  collapse(): void;
  expand(): void;
  getSize(): { readonly inPixels: number };
  isCollapsed(): boolean;
  resize(size: string): void;
}

/** The window's side columns, by side: null where one isn't shown. */
export type SideColumns = Readonly<Record<Side, SideColumn | null>>;

/** A group of columns' sizes, by column, as percentages of the group's width. */
export type ColumnLayout = Readonly<Record<string, number>>;

const SIDES = ["left", "right"] as const;
const other = (side: Side): Side => (side === "left" ? "right" : "left");
const isOpen = (column: SideColumn | null): boolean => column !== null && !column.isCollapsed();

/**
 * Opens collapsed side column `column`, at `width` if given, and keeps it open (#1742): where the
 * library leaves it folded, at the default width. The library folds a column given less than about
 * half its smallest width (118 px). The widths the window folds columns at are checked as they're
 * read ({@link foldedWidth}), but a saved layout's percentage, taken of a narrower window, can still
 * come to that.
 */
export function expandTo(column: SideColumn, width?: string): void {
  column.expand();
  if (width !== undefined) column.resize(width);
  if (column.isCollapsed()) column.resize(SIDE_DEFAULT_WIDTH);
}

/** A width such as "300px" or "30%" as a percentage of `windowWidth`. */
function asPercent(width: string, windowWidth: number): number {
  const value = Number.parseFloat(width);
  return width.endsWith("%") ? value : (value / windowWidth) * 100;
}

/**
 * The side columns' folding and opening (#1166, #1742), apart from React and the panels' library,
 * which the layout gives it as handles. It tells the columns the person folded from those the app
 * folded for the window: those it opens again when the window is wide, and keeps out of what's
 * saved, so the person's own layout is kept.
 */
export class ColumnFolds {
  /** Whether the window is narrow ({@link nextNarrow}). */
  #narrow: boolean;
  /** The columns the app folded, not the person, and the widths they open at again. */
  readonly #folded: Partial<Record<Side, string>> = {};
  /** Each column's last width open, of {@link SIDE_MIN_PX} or more ({@link foldedWidth}). */
  readonly #lastOpen: Partial<Record<Side, number>> = {};
  /**
   * The columns not opened since the window started: the left one when it started as its strip
   * (#1166). The library opens a column it never collapsed at its smallest width (200 px), so its
   * first opening is sized to the default.
   */
  readonly #neverOpened: Record<Side, boolean>;
  /** The side columns' handles, as the library gives them ({@link attach}). */
  readonly #columns: Record<Side, SideColumn | null> = { left: null, right: null };
  /**
   * Each side column's callback ref, for its panel's `panelRef`: the library gives it the
   * column's handle, and null as it goes.
   */
  readonly attach: Readonly<Record<Side, (column: SideColumn | null) => void>> = {
    left: (column) => {
      this.#columns.left = column;
    },
    right: (column) => {
      this.#columns.right = column;
    },
  };

  /**
   * The window starts `windowWidth` wide, the left column as its strip if `leftStartsFolded`. A
   * saved layout the window folded a column of as it started (`folded`) has it open again at its
   * saved width once the window is wide.
   */
  constructor(start: {
    readonly windowWidth: number;
    readonly leftStartsFolded: boolean;
    readonly folded?: { readonly side: Side; readonly width: string } | undefined;
  }) {
    this.#narrow = nextNarrow(false, start.windowWidth);
    this.#neverOpened = { left: start.leftStartsFolded, right: false };
    if (start.folded !== undefined) this.#folded[start.folded.side] = start.folded.width;
  }

  /**
   * A column's size, as the library reports it, in pixels; whether it's at its strip. One opened,
   * however (dragged open too), is no longer the app's to open again. A strip can read wider than
   * 36 px for a moment as the window widens, the library keeping its share of the old width, so
   * anything under {@link COLLAPSED_BELOW_PX} is a strip, not an opening (#1742).
   */
  sized(side: Side, px: number): boolean {
    if (px >= SIDE_MIN_PX) this.#lastOpen[side] = px;
    const strip = px < COLLAPSED_BELOW_PX;
    if (!strip) {
      this.#neverOpened[side] = false;
      delete this.#folded[side];
    }
    return strip;
  }

  /**
   * The window is now `windowWidth` wide. Crossing into narrow with both columns open folds the
   * left, calling `beforeFold` first; crossing back opens the columns the app folded. Only as it
   * crosses ({@link nextNarrow}): a column the person opens in a narrow window stays open.
   */
  resized(windowWidth: number, beforeFold?: (side: Side) => void): void {
    const columns = this.#columns;
    const now = nextNarrow(this.#narrow, windowWidth);
    if (now === this.#narrow) return;
    this.#narrow = now;
    if (now) {
      const side = sideToFold(windowWidth, {
        left: isOpen(columns.left),
        right: isOpen(columns.right),
      });
      if (side === undefined) return;
      beforeFold?.(side);
      this.#fold(side, columns);
      return;
    }
    for (const side of SIDES) {
      const width = this.#folded[side];
      const column = columns[side];
      delete this.#folded[side];
      if (width === undefined || column === null || !column.isCollapsed()) continue;
      expandTo(column, width);
    }
  }

  /**
   * Opens collapsed column `side`. In a narrow window the other folds to its strip first
   * (`sideToClose`), for the window, so the column opens into the room it frees and the page stays
   * at half its size or more (#1166); it opens again once the window is wide. A column opens at
   * the width it had when the app folded it, or the default on its first opening.
   */
  open(side: Side, windowWidth: number): void {
    const columns = this.#columns;
    const column = columns[side];
    if (column === null || !column.isCollapsed()) return;
    const close = sideToClose(windowWidth, side, isOpen(columns[other(side)]));
    if (close !== undefined) this.#fold(close, columns);
    expandTo(
      column,
      this.#folded[side] ?? (this.#neverOpened[side] ? SIDE_DEFAULT_WIDTH : undefined),
    );
    this.#neverOpened[side] = false;
    delete this.#folded[side];
  }

  /** Side column `side`'s handle, or null where it isn't shown. */
  column(side: Side): SideColumn | null {
    return this.#columns[side];
  }

  /** Folds open column `side`, as the person asks, or opens it, as {@link open} does. */
  toggle(side: Side, windowWidth: number): void {
    const column = this.#columns[side];
    if (isOpen(column)) column?.collapse();
    else this.open(side, windowWidth);
  }

  /**
   * The side columns' layout to save, from `next`, the layout now: each column the app folded is
   * put back at its size in `saved`, or else at the width it opens at again, the centre taking the
   * difference. What the app folds for the window is never saved as the person's (#1742).
   */
  toSave(next: ColumnLayout, saved: ColumnLayout | undefined, windowWidth: number): ColumnLayout {
    const columns = this.#columns;
    let layout = next;
    for (const side of SIDES) {
      const width = this.#folded[side];
      const now = layout[side];
      if (width === undefined || now === undefined || columns[side]?.isCollapsed() !== true) {
        continue;
      }
      const open = saved?.[side] ?? asPercent(width, windowWidth);
      layout = { ...layout, [side]: open, center: (layout["center"] ?? 0) + now - open };
    }
    return layout;
  }

  /** Folds open column `side` for the window, noting the width it opens at again. */
  #fold(side: Side, columns: SideColumns): void {
    const column = columns[side];
    if (column === null || column.isCollapsed()) return;
    const width = foldedWidth(column.getSize().inPixels, this.#lastOpen[side]);
    this.#folded[side] = width === undefined ? SIDE_DEFAULT_WIDTH : `${width}px`;
    column.collapse();
  }
}
