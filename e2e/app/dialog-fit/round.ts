import { basename } from "node:path";
import { expect, test } from "@playwright/test";
import { timeForRun } from "../budget.js";
import { sideTab } from "../editor.js";
import { type FitFault, titleBarFaults, titleBarLayout } from "../fits.js";
import { chooseFromMenu } from "../menus.js";
import { saveStatus } from "../save-status.js";
import { CASES, type Context, connectAiApp, failSaves } from "./cases.js";
import { ROUNDS } from "./rounds.js";
import { checkCase, expectFaults, firstLines, start } from "./run.js";
import { closeAll, leaveNothingShowing, removeFolders } from "./state.js";

// Every dialog and panel fits the window (product owner, 26 Nov 2026; #1433): each one the UX/UI
// review of 25 Nov 2026 opened (its §2), at 960 × 600 and 1366 × 768, in Dark and Light, at 125%
// text, and at Windows' 150% and 125% display scaling (#2639), held to the same rules (`fits.ts`):
// - 2: inside the window, its top below the title bar;
// - 3: nothing in it scrolls sideways;
// - 4: when something inside it scrolls, it doesn't scroll itself as well;
// - 5: its top stays put through each change of state driven here;
// - 6: the title bar fits with every optional control showing;
// - 9: a select's choice cut short shows whole in its tooltip (#2050), in every round;
// - 10: a menu's item that's off says why, under it or under the last of its run (UR-11, UR-13,
//   #2251), in every round that opens menus, on opening and after each change.
// A dialog, panel or title bar control added later is added to CASES (`docs/extending.md`).
//
// One broken dialog doesn't hide the rest: each case is a step whose rules are soft, and a case
// that leaves something open relaunches the app for the next. A fault known and filed is listed
// in KNOWN_FAULTS, which asserts that exact fault is still there until its fix removes the entry.
//
// Each round is a spec file of its own in this folder, `<slug>.spec.ts`: CI's E2E parts are groups
// of whole files, and the six rounds in one file took over half a part on every system (#2739).
// Every round's file is the same: `test(...fitRound(import.meta.filename))`. It calls `test()`
// itself because Playwright places a test, in its report and in the logs `pnpm e2e-durations`
// reads, where `test()` is called: a call here would put every round under this file's name.
// `dialog-fit-checks.spec.ts` checks every round in ROUNDS has its file, and every file its round.

/** How many cases a round may fail to check before it stops: past that, what they share is broken. */
const GIVE_UP_AFTER = 5;

/**
 * The test of the round its spec `file` is named for (`<slug>.spec.ts`), as `test()` takes it: its
 * title, and every case in CASES the round opens, then the title bar with its optional controls
 * showing. Removes the folders it made after the file's tests (`removeFolders`).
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
    // About sixty cases, each opened, measured and closed: 40 s to 3 minutes a round in CI, the
    // rounds that drive each case's changes of state the longest. A round whose cases can't be
    // checked stops after GIVE_UP_AFTER of them, each given up in 10 s, well within this: Add Page
    // › Blog's case gives its click, its post's check and the switch back to Home 30 s each on CI,
    // beyond the 10 s every other step has (#2481). Locally, three times as long:
    // a machine busy with other worktrees' checks ran rounds 4–10 times slower than CI (#1690).
    test.setTimeout(timeForRun(4 * 60_000));
    let context: Context | undefined = await start(round);
    const unchecked: string[] = [];
    let failed = 0;
    try {
      for (const each of CASES) {
        if (each.when?.(round) === false) continue;
        if (round.dialogsOnly === true && each.kind !== "dialog") continue;
        if (failed >= GIVE_UP_AFTER) {
          unchecked.push(`the rest: ${failed} cases couldn't be checked, so the round stopped`);
          break;
        }
        const current: Context = context;
        const before = unchecked.length;
        try {
          await test.step(each.name, () => checkCase(current, each));
        } catch (error) {
          unchecked.push(`${each.name}: ${firstLines(error)}`);
        } finally {
          await each.after?.(current).catch((error: unknown) => {
            unchecked.push(`${each.name}, after it: ${firstLines(error)}`);
          });
        }
        const closed = await closeAll(current.page).catch(() => false);
        // A tooltip the case left open is the case's, not the next one's to trip over (#2639).
        const leftOver = closed
          ? await leaveNothingShowing(current.page).then(
              (tooltip) =>
                tooltip === undefined ? undefined : `left a tooltip showing ("${tooltip}")`,
              (error: unknown) => `couldn't move the pointer off it: ${firstLines(error)}`,
            )
          : undefined;
        if (leftOver !== undefined) {
          unchecked.push(`${each.name}: ${leftOver}, so the app was started again`);
        }
        if (!closed || leftOver !== undefined || each.changesTheSite === true) {
          if (!closed) {
            unchecked.push(`${each.name}: left something open, so the app was started again`);
          }
          await current.app.close().catch(() => undefined);
          context = undefined;
          try {
            context = await start(round);
          } catch (error) {
            unchecked.push(`the app couldn't be started again: ${firstLines(error)}`);
          }
        }
        if (unchecked.length > before) failed++;
        if (context === undefined) break;
      }
      const ready = context;

      // The title bar with its optional controls showing: the phone preview's cue (left on by its
      // case), the Advanced mark (#1749), Site Check's longest count, Undo with steps, a failed
      // save's "Not saved" (#2447), and the connected AI apps' status, on every system: an app
      // that connects directly needs no keychain (AIA-19).
      if (ready !== undefined && failed < GIVE_UP_AFTER) {
        await test
          .step("the title bar, its optional controls showing", async () => {
            const { app, page } = ready;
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
              ).toBeVisible({ timeout: 15_000 });
              await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
            }
            // A step to undo: a section added, whose save main refuses, so "Not saved" shows.
            const saves = await failSaves(app);
            let connected: { remove(): Promise<void> } | undefined;
            try {
              const add = await sideTab(page, "Left", "Add");
              await add.getByRole("button", { name: "Hero", exact: true }).click();
              await expect(
                page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }),
              ).toBeEnabled();
              await expect(saveStatus(page)).toHaveAttribute("data-status", "error", {
                timeout: 15_000,
              });
              connected = await connectAiApp(ready);
              // In each mode, as New and Open and Undo's steps fold at other widths in Advanced
              // (#1749): Simple first, then Advanced mode's mark, at every width (UR-9). The px
              // popover's case, last, leaves Advanced on; a round that skips it doesn't.
              const mark = page
                .getByRole("banner")
                .getByRole("button", { name: "Advanced", exact: true });
              for (const level of ["Simple", "Advanced"] as const) {
                const shown = (await mark.count()) > 0;
                if (shown !== (level === "Advanced")) {
                  await chooseFromMenu(app, page, "View", `Use ${level} Mode`);
                }
                if (level === "Advanced") await expect(mark).toBeVisible();
                else await expect(mark).toHaveCount(0);
                let faults: FitFault[] = [];
                await expect
                  .poll(async () => {
                    faults = titleBarFaults(await titleBarLayout(page, "99 to fix"));
                    return faults.length;
                  })
                  .toBe(0)
                  .catch(() => undefined);
                expectFaults(`the title bar in ${level} mode`, round, faults);
              }
            } finally {
              await connected?.remove();
              await saves();
            }
          })
          .catch((error: unknown) => {
            unchecked.push(`the title bar: ${firstLines(error)}`);
          });
      }
    } finally {
      await context?.app.close().catch(() => undefined);
    }
    expect(unchecked, `${round.name}: cases that couldn't be checked`).toEqual([]);
  };
  return [title, check];
}
