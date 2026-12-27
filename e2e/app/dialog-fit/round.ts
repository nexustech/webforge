import { basename } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { timeForRun } from "../budget.js";
import { sideTab } from "../editor.js";
import { type FitFault, sizeWindow, titleBarFaults, titleBarLayout } from "../fits.js";
import { chooseFromMenu } from "../menus.js";
import { failSaves, holdSaves, pressSave, saveStatus } from "../save-status.js";
import {
  CASES,
  type Context,
  connectAiApp,
  type FitCase,
  type FitWindow,
  nameIn,
} from "./cases.js";
import { ROUNDS, type Round } from "./rounds.js";
import { checkCase, expectFaults, firstLines, showStartScreen, start } from "./run.js";
import { closeAll, leaveNothingShowing, removeFolders } from "./state.js";

// Every dialog and panel fits the window (product owner, 26 Nov 2026; #1433): each one the UX/UI
// review of 25 Nov 2026 opened (its §2), at 960 × 600 and 1366 × 768, in Dark and Light, at 125%
// text, and at Windows' 150% and 125% display scaling (#2639), held to the same rules (`fits.ts`):
// - 2: inside the window, its top below the title bar;
// - 3: nothing in it scrolls sideways;
// - 4: when something inside it scrolls, it doesn't scroll itself as well;
// - 5: its top stays put through each change of state driven here;
// - 6: the title bar fits with every optional control showing, and in a round of its own at every
//   width it folds at (#2475);
// - 9: a select's choice cut short shows whole in its tooltip (#2050), in every round;
// - 10: a menu's item that's off says why, under it or under the last of its run (UR-11, UR-13,
//   #2251), in every round that opens menus, on opening and after each change.
// The start screen's dialogs and menus, and its title bar, are held to them too, at the round's end
// (#2370), but for the keyboard's (7 and 8, `Round.rules`).
// A dialog, panel or title bar control added later is added to CASES (`docs/extending.md`).
//
// One broken dialog doesn't hide the rest: each case is a step whose rules are soft, and a case
// that leaves something open, or can't put back what it changed, relaunches the app for the next. A fault known and filed is listed
// in KNOWN_FAULTS, which asserts that exact fault is still there until its fix removes the entry.
//
// Each round is a spec file of its own in this folder, `<slug>.spec.ts`: CI's E2E parts are groups
// of whole files, and the six rounds in one file took over half a part on every system (#2739).
// Every round's file is the same: `test(...fitRound(import.meta.filename))`. It calls `test()`
// itself because Playwright places a test, in its report and in the logs `pnpm e2e-durations`
// reads, where `test()` is called: a call here would put every round under this file's name.
// `dialog-fit-checks.spec.ts` checks every round in ROUNDS has its file, and every file its round.

/**
 * How many cases a window may fail to check before the round stops there: past that, what they share
 * is broken. The start screen's are counted on their own (#2370).
 */
const GIVE_UP_AFTER = 5;

/** The cases `round` opens in `window` on this system, in order. */
function casesIn(window: FitWindow, round: Round): readonly FitCase[] {
  return CASES.filter(
    (each) =>
      (each.windows ?? ["editor"]).includes(window) &&
      each.when?.(round) !== false &&
      (round.dialogsOnly !== true || each.kind === "dialog"),
  );
}

/** A round under way: its app, and what couldn't be checked so far. */
export type RoundRun = {
  readonly round: Round;
  /** The app as the last case left it; undefined once it couldn't be started again. */
  context: Context | undefined;
  readonly unchecked: string[];
};

/**
 * Adds `what` to what `run` couldn't check, and logs it at once: a round stopped at the test's
 * timeout never gets to list them at its end.
 */
function note(run: RoundRun, what: string): void {
  run.unchecked.push(what);
  console.log(`[dialog-fit] ${run.round.name}: couldn't be checked: ${what}`);
}

/** Runs `check` as a step named `name`. Whether it could be: said in `run.unchecked` if not. */
async function checked(run: RoundRun, name: string, check: () => Promise<void>): Promise<boolean> {
  try {
    await test.step(name, check);
    return true;
  } catch (error) {
    note(run, `${name}: ${firstLines(error)}`);
    return false;
  }
}

/**
 * Checks `cases` in the window `run`'s app shows, each a step of its own. The app is started again,
 * showing the same window, after a case that leaves something open, whose `after` fails or that
 * changes the site. Whether the app is fit to go on with: not once GIVE_UP_AFTER cases couldn't be
 * checked, where it stops, or the app couldn't be started again.
 */
export async function checkCases(run: RoundRun, cases: readonly FitCase[]): Promise<boolean> {
  const { unchecked } = run;
  let failed = 0;
  for (const each of cases) {
    const current = run.context;
    if (current === undefined) return false;
    const name = nameIn(each.name, current.window);
    if (failed >= GIVE_UP_AFTER) {
      note(
        run,
        `${nameIn("the rest", current.window)}: ${failed} cases couldn't be checked, so the round stopped`,
      );
      return false;
    }
    const before = unchecked.length;
    await checked(run, name, () => checkCase(current, each));
    // What it left, for the app to be started again: the next case mustn't start from it.
    const left: string[] = [];
    await each.after?.(current).catch((error: unknown) => {
      left.push(`couldn't be put back (${firstLines(error)})`);
    });
    if (!(await closeAll(current.page).catch(() => false))) {
      left.push("left something open");
    } else {
      // A tooltip the case left open is the case's, not the next one's to trip over (#2639).
      await leaveNothingShowing(current.page).then(
        (tooltip) => {
          if (tooltip !== undefined) left.push(`left a tooltip showing ("${tooltip}")`);
        },
        (error: unknown) => {
          left.push(`couldn't move the pointer off it: ${firstLines(error)}`);
        },
      );
    }
    if (left.length > 0) {
      note(run, `${name}: ${left.join(" and ")}, so the app was started again`);
    }
    if (left.length > 0 || each.changesTheSite === true) await startAgain(run, current.window);
    if (unchecked.length > before) failed++;
  }
  return run.context !== undefined && failed < GIVE_UP_AFTER;
}

/** Closes `run`'s app, if it has one, and starts it again showing `window`, saying so if it can't. */
async function startAgain(run: RoundRun, window: FitWindow): Promise<void> {
  await run.context?.app.close().catch(() => undefined);
  run.context = undefined;
  try {
    run.context = await start(run.round, window);
  } catch (error) {
    note(run, `${nameIn("the app", window)}, couldn't be started again: ${firstLines(error)}`);
  }
}

/**
 * The test of the round its spec `file` is named for (`<slug>.spec.ts`), as `test()` takes it: its
 * title, and every case in CASES the round opens in the editor, then the title bar with its optional
 * controls showing, then the cases the start screen has, and its title bar (#2370). Removes the
 * folders it made after the file's tests (`removeFolders`).
 */
export function fitRound(file: string): readonly [title: string, check: () => Promise<void>] {
  const slug = basename(file, ".spec.ts");
  const round = ROUNDS.find((each) => each.slug === slug);
  if (round === undefined) {
    throw new Error(
      `No round in ROUNDS has the slug "${slug}": ${ROUNDS.map((each) => each.slug).join(", ")}`,
    );
  }

  test.afterAll(removeFolders);

  const title = `every dialog and panel fits the window, ${round.name} (#1433)`;
  const check = async () => {
    test.skip(
      round.systems !== undefined && !round.systems.includes(process.platform),
      `${round.name} runs on ${round.systems?.join(" and ")} only (rounds.ts says why)`,
    );
    // About eighty cases in the two windows, each opened, measured and closed: 50 s to 3.5 minutes a
    // round in CI, the rounds that drive each case's changes of state the longest, and 960 × 600 in
    // Dark, on macOS, the longest of them (204 s of the 4 minutes it had, 24 Dec 2026, #2370). A
    // window whose cases can't be checked stops after GIVE_UP_AFTER of them, each given up in 10 s:
    // within this for one window, but maybe not for both, with the app started again after each, so
    // what couldn't be checked is logged as it happens (`note`). Add Page › Blog's case gives its
    // click, its post's check and the switch back to Home 30 s each on CI, beyond the 10 s every
    // other step has (#2481). Locally, three times as long: a machine busy with other worktrees'
    // checks ran rounds 4–10 times slower than CI (#1690).
    test.setTimeout(timeForRun(5 * 60_000));
    if (round.titleBarOnly === true) {
      const context = await start(round);
      try {
        await checkTitleBarWidths(context);
      } finally {
        await context.app.close();
      }
      return;
    }
    const run: RoundRun = { round, context: await start(round), unchecked: [] };
    const { unchecked } = run;
    const cases = casesIn("editor", round);
    const startCases = casesIn("start", round);
    console.log(
      `[dialog-fit] ${round.name}: ${cases.length} cases in the editor, ${startCases.length} on the start screen`,
    );
    try {
      const editor = (await checkCases(run, cases)) ? run.context : undefined;
      const asLeft =
        editor !== undefined &&
        (await checked(run, "the title bar, its optional controls showing", () =>
          checkTitleBar(editor),
        ));

      // The start screen, in the same app, its site closed. The app is started again first where the
      // editor's cases stopped or the title bar's step failed: closing the site mustn't rest on how
      // they left it.
      if (asLeft) {
        try {
          run.context = await showStartScreen(editor);
        } catch (error) {
          note(
            run,
            `the start screen, from File › Close Site: ${firstLines(error)}, so the app was started again`,
          );
          await startAgain(run, "start");
        }
      } else {
        await startAgain(run, "start");
      }
      const onStart = run.context;
      if (onStart !== undefined) {
        const titleBar = nameIn("the title bar", "start");
        await checked(run, titleBar, async () => {
          await expectTitleBarFits(titleBar, onStart);
        });
        await checkCases(run, startCases);
      }
    } finally {
      await run.context?.app.close().catch(() => undefined);
    }
    expect(unchecked, `${round.name}: cases that couldn't be checked`).toEqual([]);
  };
  return [title, check];
}

/** Site Check's widest text with something found, and with nothing: whole, then short. */
const COUNTS = [
  ["99 to fix · 99 tips", "99 to fix"],
  ["No problems", "0 to fix"],
] as const;

/**
 * Rule 6: `context`'s title bar fits as it is now, in the editor with each of {@link COUNTS} (the
 * start screen has no Site Check), or as {@link KNOWN_FAULTS} has it for `name`. Returns the least
 * its search box has over its own least, in px.
 */
async function expectTitleBarFits(name: string, context: Context): Promise<number> {
  const { page, round } = context;
  const found: FitFault[] = [];
  const spares: number[] = [];
  for (const [whole, short] of context.window === "start" ? [[]] : COUNTS) {
    // A bar that couldn't be measured is a fault, never a pass.
    let faults: FitFault[] = [{ rule: 6, says: "the title bar wasn't measured in time" }];
    let spare = Number.NaN;
    await expect
      .poll(async () => {
        try {
          const layout = await titleBarLayout(page, short, whole);
          spare = layout.searchWidth - 140;
          faults = titleBarFaults(layout);
        } catch (error) {
          spare = Number.NaN;
          faults = [{ rule: 6, says: `the title bar wasn't measured: ${String(error)}` }];
        }
        return faults.length;
      })
      .toBe(0)
      .catch(() => undefined);
    const shown = whole === undefined ? "" : `with “${whole}”, `;
    found.push(...faults.map((each) => ({ ...each, says: shown + each.says })));
    spares.push(spare);
  }
  expectFaults(name, round, found);
  return Math.min(...spares);
}

/**
 * The editor's title bar with its optional controls showing: the phone preview's cue (left on by its
 * case), the Advanced mark (#1749), Site Check's longest count, Undo with steps, a failed save's
 * "Not saved" (#2447), and the connected AI apps' status, on every system: an app that connects
 * directly needs no keychain (AIA-19).
 */
async function checkTitleBar(context: Context): Promise<void> {
  const { app, page } = context;
  await phonePreviewOn(context);
  // A step to undo: a section added, whose save main refuses, so "Not saved" shows.
  const saves = await failSaves(app);
  let connected: { remove(): Promise<void> } | undefined;
  try {
    await addStep(page);
    await expect(saveStatus(page)).toHaveAttribute("data-status", "error", {
      timeout: 15_000,
    });
    connected = await connectAiApp(context);
    // In each mode, as New and Open and Undo's steps fold at other widths in Advanced
    // (#1749). The px popover's case, last, leaves Advanced on; a round that skips it doesn't.
    for (const level of LEVELS) {
      await switchTo(context, level);
      await expectTitleBarFits(`the title bar in ${level} mode`, context);
    }
  } finally {
    await connected?.remove();
    await saves();
  }
}

/** Has the phone preview's cue in the title bar, its dialog closed. */
async function phonePreviewOn({ app, page }: Context): Promise<void> {
  if (
    (await page
      .getByRole("banner")
      .getByRole("button", { name: /Phone Preview|Phone preview on/ })
      .count()) === 0
  ) {
    await chooseFromMenu(app, page, "File", "Preview on Phone…");
    const dialog = page.getByRole("dialog", { name: "Preview on your phone" });
    await expect(dialog.getByRole("img", { name: "QR code of the preview's address" })).toBeVisible(
      { timeout: 15_000 },
    );
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    // Until it has faded out, the rest of the window is hidden from `getByRole`, and an open side
    // column is taken for a folded one.
    await expect(dialog).toHaveCount(0);
  }
}

/** A step to undo: a section added to the page. */
async function addStep(page: Page): Promise<void> {
  const add = await sideTab(page, "Left", "Add");
  await add.getByRole("button", { name: "Hero", exact: true }).click();
  await expect(
    page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }),
  ).toBeEnabled();
}

const LEVELS = ["Simple", "Advanced"] as const;

/** Switches to `level`'s mode, Advanced's mark in the title bar at every width (UR-9). */
async function switchTo({ app, page }: Context, level: (typeof LEVELS)[number]): Promise<void> {
  const mark = page.getByRole("banner").getByRole("button", { name: "Advanced", exact: true });
  if ((await mark.count()) > 0 !== (level === "Advanced")) {
    await chooseFromMenu(app, page, "View", `Use ${level} Mode`);
  }
  if (level === "Advanced") await expect(mark).toBeVisible();
  else await expect(mark).toHaveCount(0);
}

/**
 * The least room a bar has here: what the window's controls leave of a 1024 px screen's 819 px at
 * 125% text (#1195), where they take less of the page than at this round's 100%.
 */
const LEAST_ROOM = 705;

/** Widths checked besides the folds' and the least: the smallest window, the one the app opens at, and the widest. */
const OPENS_AT = 1280;
const WIDEST = 1536;
const MORE_WIDTHS = [960, OPENS_AT, WIDEST];

/**
 * The window's widths each side of every width something in the title bar folds at, widest first.
 * The folds are read from the page's own styles, so one added later is checked with no change here;
 * they go by the bar's room, which is the window less its controls and the bar's padding.
 */
async function foldWidths(page: Page): Promise<number[]> {
  const { folds, beside } = await page.getByRole("banner").evaluate((header) => {
    const found = new Set<number>();
    const read = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSContainerRule && rule.containerName === "title-bar") {
          const width = /([\d.]+)px/.exec(rule.containerQuery)?.[1];
          if (width !== undefined) found.add(Number(width));
        }
        if ("cssRules" in rule) read(rule.cssRules as CSSRuleList);
      }
    };
    for (const sheet of document.styleSheets) read(sheet.cssRules);
    const { paddingLeft, paddingRight } = getComputedStyle(header);
    return {
      folds: [...found],
      beside: Number.parseFloat(paddingLeft) + Number.parseFloat(paddingRight),
    };
  });
  // Both modes' lists, in title-bar-folds.ts: fewer, and they weren't read.
  expect(folds.length, "the title bar's folds, read from its styles").toBeGreaterThanOrEqual(9);
  const least = Math.ceil(LEAST_ROOM + beside);
  const widths = folds.flatMap((fold) => {
    const from = Math.ceil(fold + beside);
    return [from, from - 1];
  });
  return [...new Set([...widths, least, ...MORE_WIDTHS])]
    .filter((width) => width >= least && width <= WIDEST)
    .toSorted((a, b) => b - a);
}

/**
 * The title bar at every width it folds at (#2475), in each mode, with every optional control on:
 * at the round's size with each save status, then at {@link foldWidths} with the two that change
 * its length most, "Not saved" and "Saving…". The window the app opens at has the menus' titles.
 */
async function checkTitleBarWidths(context: Context): Promise<void> {
  const { app, page, round } = context;
  await phonePreviewOn(context);
  const failing = await failSaves(app);
  await addStep(page);
  await expect(saveStatus(page)).toHaveAttribute("data-status", "error", { timeout: 15_000 });
  await connectAiApp(context);

  const widths = await foldWidths(page);
  const sweep = async (status: string, at: readonly number[]) => {
    for (const level of LEVELS) {
      await sizeWindow(app, page, round);
      await switchTo(context, level);
      const spares: string[] = [];
      for (const width of at) {
        await sizeWindow(app, page, { ...round, width });
        const spare = await expectTitleBarFits(
          `the title bar in ${level} mode, “${status}”, ${width} px wide`,
          context,
        );
        spares.push(`${width}: ${spare.toFixed(1)}`);
        const banner = page.getByRole("banner");
        // macOS's menus are in the system's menu bar (LF-13).
        if (width === OPENS_AT && process.platform !== "darwin") {
          await expect(
            banner.getByRole("menubar", { name: "App menu" }).getByRole("menuitem"),
          ).toHaveText(["File", "Edit", "View", "Site", "Help"]);
        }
        if (width === WIDEST) {
          await expect(banner.getByRole("button", { name: "Stop Phone Preview" })).toBeVisible();
        }
      }
      // How near its limit each fold is, which differs by system: Linux's type is wider.
      console.log(`[dialog-fit] ${level}, “${status}”, px to spare at ${spares.join(", ")}`);
    }
  };
  await sweep("Not saved", [round.width, ...widths]);

  // Let go, tried again at once, and saved.
  await failing();
  await pressSave(app);
  await expect(saveStatus(page)).toHaveAttribute("data-status", "saved", { timeout: 15_000 });
  await sweep("Saved", [round.width]);

  const holding = await holdSaves(app);
  await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
  await pressSave(app);
  await expect(saveStatus(page)).toHaveAttribute("data-status", "saving");
  await sweep("Saving…", [round.width, ...widths]);
  await holding();
  await expect(saveStatus(page)).toHaveAttribute("data-status", "saved", { timeout: 15_000 });
}
