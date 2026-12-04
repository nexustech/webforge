import { describe, expect, it } from "vitest";
import {
  COLLAPSED_BELOW_PX,
  ColumnFolds,
  type ColumnLayout,
  expandTo,
  foldedWidth,
  NARROW_LEEWAY_PX,
  NARROW_WINDOW_PX,
  nextNarrow,
  SIDE_MIN_PX,
  type Side,
  type SideColumn,
  sideToClose,
  sideToFold,
  startsLeftCollapsed,
} from "./narrow-window.js";

describe("the side columns in a narrow window (#1166)", () => {
  it("starts the left column as its strip on a first open below 1100 px", () => {
    expect(startsLeftCollapsed(960, false)).toBe(true);
    expect(startsLeftCollapsed(NARROW_WINDOW_PX - 1, false)).toBe(true);
    // Wide enough for both.
    expect(startsLeftCollapsed(NARROW_WINDOW_PX, false)).toBe(false);
    expect(startsLeftCollapsed(1440, false)).toBe(false);
  });

  it("keeps the person's own layout once they've left one, at any width", () => {
    expect(startsLeftCollapsed(960, true)).toBe(false);
  });

  it("folds the other side column when one opens below 1100 px, while it's open", () => {
    expect(sideToClose(960, "left", true)).toBe("right");
    expect(sideToClose(960, "right", true)).toBe("left");
    // Nothing to fold, or room for both.
    expect(sideToClose(960, "left", false)).toBeUndefined();
    expect(sideToClose(1280, "left", true)).toBeUndefined();
  });

  it("folds the left column by itself below 1100 px while both are open (#1742)", () => {
    expect(sideToFold(960, { left: true, right: true })).toBe("left");
    expect(sideToFold(NARROW_WINDOW_PX - 1, { left: true, right: true })).toBe("left");
    // Room for both, or one already folded.
    expect(sideToFold(NARROW_WINDOW_PX, { left: true, right: true })).toBeUndefined();
    expect(sideToFold(960, { left: false, right: true })).toBeUndefined();
    expect(sideToFold(960, { left: true, right: false })).toBeUndefined();
  });

  it("is wide again only past a few pixels' leeway, so a drag across the line doesn't flap (#1742)", () => {
    // Made narrow below the line.
    expect(nextNarrow(false, NARROW_WINDOW_PX - 1)).toBe(true);
    expect(nextNarrow(false, NARROW_WINDOW_PX)).toBe(false);
    // Narrow stays narrow until past the leeway.
    expect(nextNarrow(true, NARROW_WINDOW_PX + 1)).toBe(true);
    expect(nextNarrow(true, NARROW_WINDOW_PX + NARROW_LEEWAY_PX - 1)).toBe(true);
    expect(nextNarrow(true, NARROW_WINDOW_PX + NARROW_LEEWAY_PX)).toBe(false);
  });

  it("reopens a folded column at its own width, never one measured mid-change (#1742)", () => {
    expect(foldedWidth(300, 300)).toBe(300);
    // Read as the window shrank while the interface text grew to 150%: its last width open.
    expect(foldedWidth(SIDE_MIN_PX, 300)).toBe(300);
    expect(foldedWidth(112, 280)).toBe(280);
    // With none, its width as it folds, if an open column can be that narrow.
    expect(foldedWidth(240, undefined)).toBe(240);
    expect(foldedWidth(112, undefined)).toBeUndefined();
  });
});

/**
 * A side column as the panels' library sizes one, in a window `win.width` px wide: at its 36 px
 * strip when collapsed, and under 118 px, halfway to its least, it folds. Expanded, it opens at the
 * width it had before it collapsed, or `opensAt`. Each change is reported to `sized`, as the
 * library's `onResize` reports it to the layout.
 */
function stand(
  win: { width: number },
  px: number,
  sized: (px: number) => void = () => {},
  opensAt = 200,
): SideColumn {
  let before = opensAt;
  const set = (next: number) => {
    px = next;
    sized(px);
  };
  return {
    collapse: () => {
      if (px > 36) before = px;
      set(36);
    },
    expand: () => {
      if (px === 36) set(before);
    },
    getSize: () => ({ inPixels: px }),
    isCollapsed: () => px === 36,
    resize: (size) => {
      const value = Number.parseFloat(size);
      const wanted = size.endsWith("%") ? (value / 100) * win.width : value;
      set(wanted < COLLAPSED_BELOW_PX ? 36 : Math.max(wanted, SIDE_MIN_PX));
    },
  };
}

describe("expandTo", () => {
  const win = { width: 960 };

  it("opens a column at the width it's given, or where the library opens it", () => {
    const given = stand(win, 36, undefined, 275);
    expandTo(given, "240px");
    expect(given.getSize().inPixels).toBe(240);
    const own = stand(win, 36, undefined, 275);
    expandTo(own);
    expect(own.getSize().inPixels).toBe(275);
  });

  it("opens a column at the default when the width it had would fold it again (#1742)", () => {
    // A width under 118 px, as one read while the window shrank and the interface text grew was.
    const open = stand(win, 36, undefined, 275);
    expandTo(open, "112px");
    expect(open.isCollapsed()).toBe(false);
    expect(open.getSize().inPixels).toBe(300);
    // Left folded by the library itself.
    const folded = stand(win, 36, undefined, 36);
    expandTo(folded);
    expect(folded.getSize().inPixels).toBe(300);
  });
});

describe("ColumnFolds (#1742)", () => {
  /**
   * A window `width` px wide with side columns `left` and `right` px wide, and the folds of a layout
   * that started with them. The columns report their sizes as the library's do, the first at once.
   */
  function shellIn(
    width: number,
    {
      left = 300,
      right = 300,
      leftStartsFolded = false,
      folded = undefined as undefined | { side: Side; width: string },
    } = {},
  ) {
    const win = { width };
    const folds: ColumnFolds = new ColumnFolds({
      windowWidth: width,
      leftStartsFolded,
      folded,
    });
    const columns = {
      left: stand(win, left, (px) => folds.sized("left", px)),
      right: stand(win, right, (px) => folds.sized("right", px)),
    };
    folds.attach.left(columns.left);
    folds.attach.right(columns.right);
    folds.sized("left", left);
    folds.sized("right", right);
    /** The window made `next` px wide. */
    const resize = (next: number) => {
      win.width = next;
      folds.resized(next);
    };
    /** The columns' layout now, as percentages of the window. */
    const layout = (): ColumnLayout => {
      const l = (columns.left.getSize().inPixels / win.width) * 100;
      const r = (columns.right.getSize().inPixels / win.width) * 100;
      return { left: l, center: 100 - l - r, right: r };
    };
    const px = (side: Side) => columns[side].getSize().inPixels;
    return { win, folds, columns, resize, layout, px };
  }

  it("folds the left as a window with both open is made narrow, and opens it again at its width", () => {
    const shell = shellIn(1440, { left: 320 });
    shell.resize(960);
    expect(shell.columns.left.isCollapsed()).toBe(true);
    expect(shell.px("right")).toBe(300);
    shell.resize(1440);
    expect(shell.px("left")).toBe(320);
  });

  it("saves a column the window folded as the person left it: open, the centre giving way", () => {
    // Both saved open, and the window started narrow: the left starts as its strip, for the window.
    const saved = { left: 25, center: 50, right: 25 };
    const shell = shellIn(960, {
      left: 36,
      leftStartsFolded: true,
      folded: { side: "left", width: "25%" },
    });
    // The person drags the right column wider.
    shell.columns.right.resize("330px");
    const next = shell.folds.toSave(shell.layout(), saved, shell.win.width);
    expect(next["left"]).toBe(25);
    expect(next["right"]).toBeCloseTo((330 / 960) * 100);
    expect((next["left"] ?? 0) + (next["center"] ?? 0) + (next["right"] ?? 0)).toBeCloseTo(100);
    // Without a saved layout, at the width it opens at again.
    const unsaved = shellIn(1440, { left: 320 });
    unsaved.resize(960);
    expect(unsaved.folds.toSave(unsaved.layout(), undefined, 960)["left"]).toBeCloseTo(
      (320 / 960) * 100,
    );
    // And at its saved width once the window is wide.
    shell.resize(1440);
    expect(shell.px("left")).toBe(360);
  });

  it("folds the other column for the window as one opens in a narrow window: open again once wide, and never saved", () => {
    const saved = { left: 22, center: 56, right: 22 };
    const shell = shellIn(1440);
    shell.resize(960);
    shell.folds.open("left", shell.win.width);
    expect(shell.px("left")).toBe(300);
    expect(shell.columns.right.isCollapsed()).toBe(true);
    // Saved as the person left it: both open.
    const next = shell.folds.toSave(shell.layout(), saved, shell.win.width);
    expect(next["right"]).toBe(22);
    expect(next["left"]).toBeCloseTo((300 / 960) * 100);

    shell.resize(1440);
    expect(shell.px("left")).toBe(300);
    expect(shell.px("right")).toBe(300);
  });

  it("leaves a column the person folds folded, and saves it so", () => {
    const shell = shellIn(1440);
    shell.resize(960);
    shell.folds.toggle("right", shell.win.width);
    expect(shell.columns.right.isCollapsed()).toBe(true);
    const next = shell.folds.toSave(shell.layout(), { left: 21, center: 58, right: 21 }, 960);
    expect(next["right"]).toBeCloseTo((36 / 960) * 100);
    expect(next["left"]).toBe(21);
    shell.resize(1440);
    expect(shell.px("left")).toBe(300);
    expect(shell.columns.right.isCollapsed()).toBe(true);
  });

  it("leaves a folded column the person drags open as they leave it", () => {
    const shell = shellIn(1440);
    shell.resize(960);
    // Dragged open by its edge, as wide as the person likes.
    shell.columns.left.resize("250px");
    const next = shell.folds.toSave(shell.layout(), { left: 21, center: 58, right: 21 }, 960);
    expect(next["left"]).toBeCloseTo((250 / 960) * 100);
    shell.resize(1440);
    expect(shell.px("left")).toBe(250);
  });

  it("opens a column that started as its strip at the default width the first time", () => {
    const shell = shellIn(1440, { left: 36, leftStartsFolded: true });
    shell.folds.open("left", shell.win.width);
    expect(shell.px("left")).toBe(300);
    expect(shell.px("right")).toBe(300);
  });

  it("takes a strip read wider as the window widens for a strip, not an opening (#1742)", () => {
    const shell = shellIn(1440, { left: 36, leftStartsFolded: true });
    // Its share of a 960 px window, read once the window is 1440 px wide, before it's 36 px again.
    expect(shell.folds.sized("left", 54)).toBe(true);
    expect(shell.folds.sized("left", COLLAPSED_BELOW_PX - 1)).toBe(true);
    shell.folds.open("left", shell.win.width);
    expect(shell.px("left")).toBe(300);
  });

  it("doesn't fold or open a column again until the window crosses the line", () => {
    const shell = shellIn(1440);
    shell.resize(960);
    shell.folds.open("left", 960);
    // Narrow still, and within the leeway: the person's choice stays.
    shell.resize(1000);
    shell.resize(NARROW_WINDOW_PX + NARROW_LEEWAY_PX - 1);
    expect(shell.px("left")).toBe(300);
    expect(shell.columns.right.isCollapsed()).toBe(true);
  });
});
