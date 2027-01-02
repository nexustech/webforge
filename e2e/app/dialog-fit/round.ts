import { basename } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import { timeForRun } from "../budget.js";
import { sideTab } from "../editor.js";
import { type FitFault, LEAST_SPARE, sizeWindow, titleBarFaults, titleBarLayout } from "../fits.js";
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
// - 6: the title bar fits with every optional control showing, and in a round of its own with
//   room to spare at the least room there is (#2475, UR-16);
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
    // Dark, on macOS, the longest of them: 204, 228, then 258 s on the nights of 27 to 29 Dec 2026,
    // of the 5 minutes it had (#3099). A window whose cases can't be checked stops after
    // GIVE_UP_AFTER of them, each given up once a click has waited 10 s or a check 30: within this,
    // but only just when both windows do, so what couldn't be checked is logged as it happens
    // (`note`). Locally, three times as long: a machine busy with other worktrees' checks ran rounds
    // 4–10 times slower than CI (#1690).
    test.setTimeout(timeForRun(10 * 60_000));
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

/** Site Check's widest text with something found, and with nothing: its name, then what shows. */
const COUNTS = [
  ["99 to fix · 99 tips", "99 to fix"],
  ["No problems", "No problems"],
] as const;

/**
 * Rule 6: `context`'s title bar fits as it is now, in the editor with each of {@link COUNTS} (the
 * start screen has no Site Check), or as {@link KNOWN_FAULTS} has it for `name`. Returns the least
 * its search box has over its own least, in px, and the steps it's at (`titleBarLayout`): read again
 * until it has the `expected` step and room, where given, as Linux tells of the window's room late
 * (#1341).
 */
async function expectTitleBarFits(
  name: string,
  context: Context,
  expected?: { readonly step: number; readonly room: number },
): Promise<{ readonly spare: number; readonly steps: readonly number[] }> {
  const { page, round } = context;
  const found: FitFault[] = [];
  const spares: number[] = [];
  const steps: number[] = [];
  for (const [whole, short] of context.window === "start" ? [[]] : COUNTS) {
    // A bar that couldn't be measured is a fault, never a pass.
    let faults: FitFault[] = [{ rule: 6, says: "the title bar wasn't measured in time" }];
    let spare = Number.NaN;
    let step = Number.NaN;
    let room = Number.NaN;
    await expect
      .poll(
        async () => {
          try {
            const layout = await titleBarLayout(page, short, whole);
            spare = layout.spare;
            step = layout.step;
            room = layout.room;
            faults = titleBarFaults(layout);
          } catch (error) {
            spare = Number.NaN;
            step = Number.NaN;
            faults = [{ rule: 6, says: `the title bar wasn't measured: ${String(error)}` }];
          }
          const asExpected =
            expected === undefined ||
            (step === expected.step && Math.abs(room - expected.room) <= 1);
          return faults.length === 0 && asExpected;
        },
        { timeout: timeForRun(shortLimit(10_000, "a fault waits this out at each width")) },
      )
      .toBe(true)
      .catch(() => undefined);
    const shown = whole === undefined ? "" : `with “${whole}”, `;
    found.push(...faults.map((each) => ({ ...each, says: shown + each.says })));
    spares.push(spare);
    steps.push(step);
  }
  expectFaults(name, round, found);
  return { spare: Math.min(...spares), steps };
}

/**
 * The editor's title bar with its optional controls showing: the phone preview's cue (left on by its
 * case), the Advanced mark (#1749), Site Check's longest count, a failed save's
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
    await expect(saveStatus(page)).toHaveAttribute("data-status", "error");
    connected = await connectAiApp(context);
    // In each mode, as Advanced has a mark (#1749). The px popover's case, last, leaves Advanced on; a round that skips it doesn't.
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
    await expect(
      dialog.getByRole("img", { name: "QR code of the preview's address" }),
    ).toBeVisible();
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
 * The least room a bar has here, in CSS px: what the window's own controls leave of a 1024 px
 * screen's 819.2 px at 125% text (#1195). They keep their size as the text grows, so there they take
 * a fifth less of the page than at this round's 100%, where each figure was measured, on 28 Dec 2026:
 * - Windows: controls of 137 px, in the app. 819.2 − 137 / 1.25 − the bar's own 4 px.
 * - Linux: controls of 113 px, on CI (run 52387754970, ubuntu-latest). 819.2 − 113 / 1.25 − 4.
 *   That run's bar on such a screen, in small-window.spec.ts, had 20.7 px to spare.
 * - macOS: Windows' figure, as before.
 * Named, not read from the app as it runs, or a fault in the bar's layout would move the check too.
 */
const LEAST_ROOM = process.platform === "linux" ? 725 : 705;

/**
 * The room a bar has on a 1093 px screen (1366 px at 125% scaling) at 150% text, in CSS px, worked
 * out as {@link LEAST_ROOM} is: 728.7 less a share of the window's own controls and the bar's 4 px
 * (#3080).
 */
const ROOM_AT_150 = process.platform === "linux" ? 649 : 633;

/** The other widths checked: the smallest window, the one the app opens at, and the widest. */
const WIDTHS = [960, 1280, 1536];

/** The canvas toolbar's controls that never leave it, in order. */
const ALWAYS = ["Zoom", "View", "Page size", "Page shown", "Desktop", "Tablet", "Mobile"];

/**
 * What the canvas toolbar shows beside every optional control of the title bar's second row (UR-16),
 * by the page's width in CSS px: 960, then 1366 px at 150% text and 1024 px at 125%. The rest is in
 * its View menu.
 */
const TOOLS_AT = [
  [960, ["Zoom In", "Zoom Out", "Rotate", ...ALWAYS]],
  [911, ALWAYS],
  [819, ALWAYS],
] as const;

/**
 * The title bar with every optional control on, in each mode (#2475): at the round's size, the least
 * room there is ({@link LEAST_ROOM}), where its first row keeps {@link LEAST_SPARE}, and
 * {@link WIDTHS}, with each save status. Then what its second row leaves the canvas toolbar
 * ({@link TOOLS_AT}).
 */
async function checkTitleBarWidths(context: Context): Promise<void> {
  const { app, page, round } = context;
  await phonePreviewOn(context);
  const failing = await failSaves(app);
  await addStep(page);
  await expect(saveStatus(page)).toHaveAttribute("data-status", "error");
  await connectAiApp(context);

  const beside = await page.locator('[data-slot="title-bar"]').evaluate((bar) => {
    const { paddingLeft, paddingRight } = getComputedStyle(bar);
    return Number.parseFloat(paddingLeft) + Number.parseFloat(paddingRight);
  });
  const least = Math.ceil(LEAST_ROOM + beside);
  // What the window's own buttons take, the same at any width.
  const taken = round.width - (await titleBarLayout(page)).room;
  const sweep = async (status: string) => {
    for (const level of LEVELS) {
      await sizeWindow(app, page, round);
      await switchTo(context, level);
      const spares: string[] = [];
      for (const width of [round.width, least, ...WIDTHS]) {
        await sizeWindow(app, page, { ...round, width });
        const name = `the title bar in ${level} mode, “${status}”, ${width} px wide`;
        const { spare, steps } = await expectTitleBarFits(name, context, {
          step: 0,
          room: width - taken,
        });
        expect.soft(spare, `${name}: px to spare`).toBeGreaterThanOrEqual(LEAST_SPARE);
        // Its one form: nothing given up (UR-16).
        expect.soft(steps, `${name}: nothing folded`).toEqual([0, 0]);
        spares.push(`${width}: ${spare.toFixed(1)}`);
        // macOS's menus are in the system's menu bar (LF-13).
        if (process.platform !== "darwin") {
          await expect(
            page.getByRole("menubar", { name: "App menu" }).getByRole("menuitem"),
          ).toHaveText(["File", "Edit", "View", "Site", "Help"]);
        }
      }
      // How near its limit it is, which differs by system: Linux's type is wider.
      console.log(`[dialog-fit] ${level}, “${status}”, px to spare at ${spares.join(", ")}`);
    }
  };
  await sweep("Not saved");
  // With less room than that, at 150% text on a 1366 px screen at 125% scaling, Site Check's words
  // go and every control stays (#3080). In Advanced, as the sweep leaves it, then in Simple.
  for (const level of LEVELS.toReversed()) {
    await sizeWindow(app, page, round);
    await switchTo(context, level);
    const width = Math.ceil(ROOM_AT_150 + beside);
    await sizeWindow(app, page, { ...round, width });
    const name = `the title bar in ${level} mode, 1093 px at 150% text`;
    // macOS's menus aren't in the bar, so it has room for the words.
    const step = process.platform === "darwin" ? 0 : 1;
    const { spare, steps } = await expectTitleBarFits(name, context, {
      step,
      room: width - taken,
    });
    expect.soft(spare, `${name}: px to spare`).toBeGreaterThanOrEqual(0);
    expect.soft(steps, name).toEqual([step, step]);
    console.log(`[dialog-fit] ${name}: ${spare.toFixed(1)} px to spare`);
  }
  await switchTo(context, "Advanced");
  // In Advanced, whose mark the second row has too, as the sweep leaves it.
  for (const [width, tools] of TOOLS_AT) {
    await sizeWindow(app, page, { ...round, width });
    await expect
      .poll(
        async () =>
          (await titleBarLayout(page)).tools.map((tool) =>
            tool.replace(/^Page size .*/, "Page size"),
          ),
        `the canvas toolbar, ${width} px wide`,
      )
      .toEqual(tools);
  }

  // Let go, tried again at once, and saved.
  await failing();
  await pressSave(app);
  await expect(saveStatus(page)).toHaveAttribute("data-status", "saved");
  await sweep("Saved");

  const holding = await holdSaves(app);
  await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
  await pressSave(app);
  await expect(saveStatus(page)).toHaveAttribute("data-status", "saving");
  await sweep("Saving…");
  await holding();
  await expect(saveStatus(page)).toHaveAttribute("data-status", "saved");
}
