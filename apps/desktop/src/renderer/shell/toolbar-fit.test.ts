import { describe, expect, it } from "vitest";
import { nextFitLevel } from "./toolbar-fit.js";

describe("nextFitLevel (#1008)", () => {
  it("goes up a level while the content is wider than the toolbar, noting what it needed", () => {
    const needed: number[] = [];
    expect(nextFitLevel(0, { width: 400, content: 700 }, needed, 3)).toBe(1);
    expect(nextFitLevel(1, { width: 400, content: 600 }, needed, 3)).toBe(2);
    expect(needed).toEqual([700, 600]);
  });

  it("stays at the most compact level, however narrow", () => {
    expect(nextFitLevel(3, { width: 200, content: 400 }, [700, 600, 500], 3)).toBe(3);
  });

  it("takes a pixel's overflow as fitting: widths are fractional at some zooms", () => {
    expect(nextFitLevel(0, { width: 400, content: 401 }, [], 3)).toBe(0);
  });

  it("goes back down once there is room for the level below, and not before", () => {
    const needed = [700, 600];
    expect(nextFitLevel(2, { width: 599, content: 599 }, needed, 3)).toBe(2);
    expect(nextFitLevel(2, { width: 600, content: 600 }, needed, 3)).toBe(1);
    expect(nextFitLevel(1, { width: 650, content: 650 }, needed, 3)).toBe(1);
    expect(nextFitLevel(1, { width: 720, content: 720 }, needed, 3)).toBe(0);
  });

  it("stays put while it fits and the level below was never measured", () => {
    expect(nextFitLevel(0, { width: 800, content: 800 }, [], 3)).toBe(0);
    expect(nextFitLevel(1, { width: 800, content: 800 }, [], 3)).toBe(1);
  });

  it("goes back down only with the margin to spare as well (#1781)", () => {
    const needed = [240];
    expect(nextFitLevel(1, { width: 279, content: 90 }, needed, 1, 40)).toBe(1);
    expect(nextFitLevel(1, { width: 280, content: 90 }, needed, 1, 40)).toBe(0);
  });

  it("doesn't flicker as a tab strip is dragged back and forth across the point (#1781)", () => {
    // Its names need 240 px; the column moves either side of it, 40 px the margin.
    const needed: number[] = [];
    let level = 0;
    const changes: number[] = [];
    for (const width of [250, 245, 240, 239, 238, 240, 245, 255, 270, 279, 280, 250, 239, 238]) {
      // Measured as drawn: the names while they show, the icons' 90 px once folded.
      const next = nextFitLevel(level, { width, content: level === 1 ? 90 : 240 }, needed, 1, 40);
      if (next !== level) changes.push(next);
      level = next;
    }
    // Folded at 238 (a pixel's leeway), open again only at 280 (240 + 40), folded again at 238.
    expect(changes).toEqual([1, 0, 1]);
  });

  it("stays folded as a strip's search button comes and goes (#1781)", () => {
    // Folded with the button shown; a selection's end takes it away, giving its 32 px back.
    expect(nextFitLevel(1, { width: 210 + 32, content: 90 }, [240], 1, 40)).toBe(1);
  });
});
