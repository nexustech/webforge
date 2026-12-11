import { expect, test } from "@playwright/test";
import { heldShort } from "./fits.js";

// What `sizeWindow` says when a window's screen can't hold it at the size asked for, with made-up
// readings: no app is launched, so it holds whatever a system does with a window too big for its
// screen, which differs by system (#2274).

/** A 1366 × 768 screen less a 40 px taskbar. */
const WORK_AREA = { x: 0, y: 0, width: 1366, height: 728 };

test("names the work area when the window asked for is more than the screen holds (#2274)", () => {
  // 768 high asked, a 32 px frame: 800 with it, in 728. Held to 696.
  expect(
    heldShort(
      { width: 1366, height: 768 },
      { width: 1366, height: 696 },
      { x: 0, y: 0, width: 1366, height: 728 },
      WORK_AREA,
    ),
  ).toBe(
    "The screen's work area is 1366 × 728 px, so the window can't be 768 px high: with its frame's 32 px it would be 800, and it's 696. Ask for a size that fits the screen, or run on a larger one.",
  );
  // Too wide and too high at once: both said.
  expect(
    heldShort(
      { width: 1600, height: 900 },
      { width: 1350, height: 700 },
      { x: 0, y: 0, width: 1366, height: 728 },
      WORK_AREA,
    ),
  ).toBe(
    "The screen's work area is 1366 × 728 px, so the window can't be 1600 px wide: with its frame's 16 px it would be 1616, and it's 1350; and can't be 900 px high: with its frame's 28 px it would be 928, and it's 700. Ask for a size that fits the screen, or run on a larger one.",
  );
});

test("says nothing when the window isn't short, or would fit its screen (#2274)", () => {
  // At the size asked for, or a pixel off it: not short.
  expect(
    heldShort(
      { width: 960, height: 600 },
      { width: 960, height: 599 },
      { x: 20, y: 20, width: 960, height: 631 },
      WORK_AREA,
    ),
  ).toBeUndefined();
  // Short, but it would fit with its frame: something else held it, not the screen.
  expect(
    heldShort(
      { width: 960, height: 600 },
      { width: 960, height: 560 },
      { x: 20, y: 20, width: 960, height: 592 },
      WORK_AREA,
    ),
  ).toBeUndefined();
  // Not held at all, by a system that lets a window be taller than its screen: not short.
  expect(
    heldShort(
      { width: 1280, height: 2000 },
      { width: 1280, height: 2000 },
      { x: 0, y: 0, width: 1280, height: 2000 },
      WORK_AREA,
    ),
  ).toBeUndefined();
});
