import type { FitRule } from "../fits.js";

// The rounds every dialog and panel is opened in (#1433): each window size, appearance and text
// size, and the rules checked there. Split out of dialog-fit.spec.ts (#1984). Each round runs in a
// spec file of its own, `dialog-fit-<slug>.spec.ts` (#2739), which `dialog-fit-checks.spec.ts`
// checks is there.

/** A round: one window size, appearance and text size, with the rules checked in it. */
export type Round = {
  readonly name: string;
  /** Its spec file's name: `dialog-fit-<slug>.spec.ts`, which calls `fitRound("<slug>")`. */
  readonly slug: string;
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
  readonly theme: "dark" | "light";
  readonly rules: readonly FitRule[];
  /** Whether each case's changes of state are driven, for rule 5. */
  readonly changes: boolean;
  /** Whether only dialogs are opened, not menus or panels. */
  readonly dialogsOnly?: true;
};

export const ROUNDS: readonly Round[] = [
  {
    name: "960 × 600, Dark",
    slug: "960-dark",
    width: 960,
    height: 600,
    zoom: 1,
    theme: "dark",
    // Tab round each dialog at a person's pace (8) once, here: its tooltips' waits make it about
    // 30 s a round, and the Tab order doesn't change with the window's size or colours.
    rules: [2, 3, 4, 5, 6, 8, 9, 10],
    changes: true,
  },
  // Appearance changes colours, not layout: Light skips the changes of state, which Dark covers.
  {
    name: "960 × 600, Light",
    slug: "960-light",
    width: 960,
    height: 600,
    zoom: 1,
    theme: "light",
    rules: [2, 3, 4, 6, 9, 10],
    changes: false,
  },
  {
    name: "1366 × 768, Dark",
    slug: "1366-dark",
    width: 1366,
    height: 768,
    zoom: 1,
    theme: "dark",
    // The keyboard's ends (7) once, here: they don't change with the window's size or colours.
    rules: [2, 3, 4, 5, 6, 7, 9, 10],
    changes: true,
  },
  {
    name: "1366 × 768, Light",
    slug: "1366-light",
    width: 1366,
    height: 768,
    zoom: 1,
    theme: "light",
    rules: [2, 3, 4, 6, 9, 10],
    changes: false,
  },
  // At 125% the smallest window allowed, 1200 × 750, lays out as 960 × 600 does, so the round at
  // 125% is the larger window: 1366 × 768, laid out at about 1093 × 614. Don't add 960 × 600 at 125%.
  {
    name: "1366 × 768 at 125%, Dark",
    slug: "1366-125",
    width: 1366,
    height: 768,
    zoom: 1.25,
    theme: "dark",
    rules: [2, 3, 4, 5, 6, 9, 10],
    changes: true,
  },
  // Dialogs below the title bar at 150% text (#1411): Theme Studio's X was under the window's own
  // close button. The interface zoom scales the title bar and the window controls alike.
  {
    name: "1440 × 900 at 150%, Dark",
    slug: "1440-150",
    width: 1440,
    height: 900,
    zoom: 1.5,
    theme: "dark",
    rules: [2, 6, 9],
    changes: false,
    dialogsOnly: true,
  },
];
