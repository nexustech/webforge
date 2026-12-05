import { describe, expect, it } from "vitest";
import { nextStripFold, type StripFold, UNFOLD_MARGIN_PX } from "./strip-fold.js";

describe("a tab strip folding to icons (#1781)", () => {
  const shown: StripFold = { folded: false };

  it("folds once its names are wider than its room, and remembers how wide they were", () => {
    expect(nextStripFold(shown, 200, 200)).toBe(shown);
    expect(nextStripFold(shown, 200, 201)).toBe(shown);
    expect(nextStripFold(shown, 200, 202)).toEqual({ folded: true, names: 202 });
  });

  it("shows the names again only with their width and the margin to spare", () => {
    const folded: StripFold = { folded: true, names: 240 };
    expect(nextStripFold(folded, 240, 90)).toBe(folded);
    expect(nextStripFold(folded, 240 + UNFOLD_MARGIN_PX - 1, 90)).toBe(folded);
    expect(nextStripFold(folded, 240 + UNFOLD_MARGIN_PX, 90)).toEqual({ folded: false });
  });

  it("doesn't flicker as a column is dragged back and forth across the point", () => {
    // The names need 240 px; the column moves a pixel at a time either side of it.
    const names = 240;
    let fold: StripFold = shown;
    const changes: boolean[] = [];
    for (const room of [250, 245, 240, 239, 238, 240, 241, 245, 250, 255, 256, 250, 239, 238]) {
      // Measured as drawn: the names while they show, the icons' 90 px once folded.
      const next = nextStripFold(fold, room, fold.folded ? 90 : names);
      if (next.folded !== fold.folded) changes.push(next.folded);
      fold = next;
    }
    // Folded at 238 (a pixel's leeway), open again only at 256 (240 + 16), folded again at 238:
    // three changes, none at the widths between.
    expect(changes).toEqual([true, false, true]);
  });
});
