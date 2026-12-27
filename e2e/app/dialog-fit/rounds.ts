import type { FitRule } from "../fits.js";

// The rounds every dialog and panel is opened in (#1433): each window size, appearance and text
// size, and the rules checked there. Split out of dialog-fit.spec.ts (#1984). Each round runs in a
// spec file of its own beside this one, `<slug>.spec.ts` (#2739), which `dialog-fit-checks.spec.ts`
// checks is there.

/**
 * A round: one window size, appearance, text size and display scaling, with the rules checked in
 * it.
 */
export type Round = {
  readonly name: string;
  /** Its spec file's name in this folder: `<slug>.spec.ts` (`round.ts`' `fitRound`). */
  readonly slug: string;
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
  /**
   * The display's scaling, as Windows' Display settings set it (1.5 for 150%): the app is launched
   * with Chromium's `--force-device-scale-factor` (`run.ts`' `start`), and the round fails if the
   * page's `devicePixelRatio` isn't this times `zoom` (#2639). The window's size is still in the
   * app's own pixels, as a person's screen gives it. The screen's own when left out.
   */
  readonly scale?: number;
  /** The systems it runs on; every one by default. It is skipped on the rest, saying so. */
  readonly systems?: readonly NodeJS.Platform[];
  readonly theme: "dark" | "light";
  /**
   * The rules checked in it. The keyboard's, 7 and 8, are checked in the editor's window only, not
   * on the start screen (#2370): the dialogs there are the editor's, walked in the same round.
   */
  readonly rules: readonly FitRule[];
  /** Whether each case's changes of state are driven, for rule 5. */
  readonly changes: boolean;
  /** Whether only dialogs are opened, not menus or panels. */
  readonly dialogsOnly?: true;
  /**
   * Whether it opens nothing, and checks the title bar at every width it folds at instead (#2475):
   * `round.ts`' `checkTitleBarWidths`.
   */
  readonly titleBarOnly?: true;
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
  // At Windows' display scaling, where an edge falls between two screen pixels (#2639). These
  // rounds catch what doesn't fit at these sizes and faults of a whole pixel. Rule 2 measures them
  // against the window's exact size (652.8 where `innerHeight` says 653), allowing 0.25 px, but
  // half-pixel rounding passes in practice: Floating UI can move a menu 0.33 px, yet with #2552's
  // fix undone no menu at these sizes went past the window (24 Dec 2026); `1366-125` holds #2552,
  // and these rounds don't stand in for it. Each size
  // is whole screen pixels on both sides (1920 × 1005 here, 1920 × 1020 below), as a size between
  // them comes out a pixel off (670 at 125% gave 671), and fits a 1920 × 1080 screen less its
  // taskbar, CI's Windows screen. On Linux, xvfb's screen is 1280 × 1024, smaller than these
  // windows: xvfb has no window manager to hold a window to its screen, so the window runs past
  // its edge, and the page lays out at its full size, which is what the rules measure (24 Dec
  // 2026). Not on macOS: it has no fractional scaling for a person to choose, and a Retina
  // screen's scaling is 2, so these rounds would check a screen no Mac has.
  {
    name: "1280 × 670 at 150% scaling, Dark",
    slug: "1280-scaled-150",
    width: 1280,
    height: 670,
    zoom: 1,
    scale: 1.5,
    systems: ["linux", "win32"],
    theme: "dark",
    rules: [2, 3, 4, 5, 6, 9, 10],
    changes: true,
  },
  // A 1920 × 1080 laptop at Windows' 125%, the commonest screen with scaling, with 125% text as
  // well: laid out at about 1229 × 653, at a `devicePixelRatio` of 1.5625, where the menus fold
  // into Menu (below 1280). It skips the changes of state, which the round above drives.
  {
    name: "1536 × 816 at 125% scaling and 125% text, Dark",
    slug: "1536-scaled-125-text-125",
    width: 1536,
    height: 816,
    zoom: 1.25,
    scale: 1.25,
    systems: ["linux", "win32"],
    theme: "dark",
    rules: [2, 3, 4, 6, 9, 10],
    changes: false,
  },
  // The title bar alone, at 1440 × 900 and then at each side of every width something in it folds
  // at (#2475): the rounds above draw it at 960, 1093, 1229, 1280 and 1366 px, and it ran under
  // the window's own buttons at widths between and above them.
  {
    name: "1440 × 900, the title bar, Dark",
    slug: "1440-bar",
    width: 1440,
    height: 900,
    zoom: 1,
    theme: "dark",
    rules: [6],
    changes: false,
    titleBarOnly: true,
  },
];
