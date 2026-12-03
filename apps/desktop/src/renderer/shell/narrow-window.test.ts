import { describe, expect, it } from "vitest";
import {
  foldedWidth,
  NARROW_LEEWAY_PX,
  NARROW_WINDOW_PX,
  nextNarrow,
  SIDE_MIN_PX,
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
    expect(foldedWidth(SIDE_MIN_PX, 300)).toBe(SIDE_MIN_PX);
    // Read as the window shrank while the interface text grew to 150%: its last width open.
    expect(foldedWidth(112, 280)).toBe(280);
    expect(foldedWidth(SIDE_MIN_PX - 1, 280)).toBe(280);
    expect(foldedWidth(112, undefined)).toBeUndefined();
  });
});
