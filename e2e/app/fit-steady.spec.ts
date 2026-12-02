import { expect, test } from "@playwright/test";
import { type Fit, fitChanges, steadyFit } from "./fits.js";

// How `fitOf` waits for a dialog's whole reading to keep still, with made-up readings: no app is
// launched. A failure names what changed, not only that something did (#1839, anti-pattern 20).

/** A dialog's reading, at 960 × 600 below a 40 px title bar. */
const FIT: Fit = {
  top: 120,
  left: 200,
  right: 760,
  bottom: 480,
  titleBar: 40,
  bar: 40,
  window: { width: 960, height: 600 },
  sideways: [],
  ownScroll: 0,
  innerScrolls: [],
};

test("names each field of a reading that changed, from what to what (#1839)", () => {
  expect(fitChanges(FIT, FIT)).toEqual([]);
  expect(fitChanges(FIT, { ...FIT, top: 118.5, innerScrolls: ["Help"] })).toEqual([
    "top: 120 → 118.5",
    'innerScrolls: [] → ["Help"]',
  ]);
  expect(fitChanges(FIT, { ...FIT, window: { width: 960, height: 568 } })).toEqual([
    'window: {"width":960,"height":600} → {"width":960,"height":568}',
  ]);
});

test("returns the first reading given twice in a row (#1839)", async () => {
  // A list still filling in: its scroll bar comes on the second reading, then stays.
  const readings = [FIT, { ...FIT, innerScrolls: ["Help"] }, { ...FIT, innerScrolls: ["Help"] }];
  let read = 0;
  const fit = await steadyFit(
    async () => readings[Math.min(read++, readings.length - 1)] ?? FIT,
    1_000,
  );
  expect(fit.innerScrolls).toEqual(["Help"]);
  expect(read).toBe(3);
});

test("fails a reading that never keeps still, saying what kept changing (#1839)", async () => {
  // A menu whose top swaps between two places on every reading.
  let read = 0;
  const swaps = async () => ({ ...FIT, top: read++ % 2 === 0 ? 120 : 64 });
  await expect(steadyFit(swaps, 250)).rejects.toThrow(
    /didn't keep still in 250 ms: top: (120 → 64|64 → 120)$/,
  );
});
