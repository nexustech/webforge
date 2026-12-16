import { expect, test } from "@playwright/test";
import { timeForRun } from "./budget.js";
import { CASES, type Context, connectAiApp, failSaves } from "./dialog-fit/cases.js";
import { ROUNDS } from "./dialog-fit/rounds.js";
import {
  checkCase,
  expectFaults,
  firstLines,
  readyForRound,
  seedSite,
  start,
} from "./dialog-fit/run.js";
import { closeAll, removeFolders } from "./dialog-fit/state.js";
import { sideTab } from "./editor.js";
import { type FitFault, sizeWindow, titleBarFaults, titleBarLayout } from "./fits.js";
import { HAS_KEYCHAIN } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { saveStatus } from "./save-status.js";
import { settled } from "./settled.js";
import { test as fixture } from "./test.js";

// Every dialog and panel fits the window (product owner, 26 Nov 2026; #1433): each one the UX/UI
// review of 25 Nov 2026 opened (its §2), at 960 × 600 and 1366 × 768, in Dark and Light, and at
// 125% text, held to the same rules (`fits.ts`):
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

test.afterAll(removeFolders);

/** How many cases a round may fail to check before it stops: past that, what they share is broken. */
const GIVE_UP_AFTER = 5;

for (const round of ROUNDS) {
  test(`every dialog and panel fits the window, ${round.name} (#1433)`, async () => {
    // About forty cases, each opened, measured and closed: under a minute and a half a round in CI,
    // the whole file 3 to 4 minutes in one shard. A round whose cases can't be checked stops after
    // GIVE_UP_AFTER of them, each given up in 10 s, well within this: Add Page › Blog's case
    // gives its click, its post's check and the switch back to Home 30 s each on CI, beyond the
    // 10 s every other step has (#2481). Locally, three times as long:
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
        if (!closed || each.changesTheSite === true) {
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
      // save's "Not saved" (#2447), and the connected AI apps' status. That
      // needs an app's key in the system's keychain, which Linux's runners haven't got, so Linux
      // checks the title bar without it; Windows and macOS with it.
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
              connected = HAS_KEYCHAIN ? await connectAiApp(ready) : undefined;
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
  });
}

/** The first round, which the Link dialog's test opens in. */
const FIRST_ROUND = ROUNDS[0];

/**
 * The app specs' fixture (test.ts) on the rounds' seeded site, in the first round's appearance:
 * the site written in the test's folder before the launch, which the fixture removes once the app
 * has closed.
 */
const seeded = fixture.extend<{ seededSite: string }>({
  seededSite: async ({ folder }, use) => {
    await use(seedSite(folder));
  },
  launch: async ({ launch, seededSite }, use) => {
    await use({
      ...launch,
      args: [...(launch.args ?? []), seededSite],
      theme: FIRST_ROUND?.theme ?? "dark",
    });
  },
});

seeded(
  "the Link dialog keeps its height through its link types after the window is resized (#1715)",
  async ({ app, page }) => {
    const round = FIRST_ROUND;
    if (round === undefined) throw new Error("no rounds");
    // Opened in a larger window, at 1366 × 768, which the case's context names as its round, as
    // `start()` gives it elsewhere; the window is then made the round's size with it open.
    const opened = { ...round, width: 1366, height: 768 };
    await readyForRound(app, page, opened);
    const context = { app, page, round: opened };
    const link = CASES.find((each) => each.name === "Link");
    if (link === undefined) throw new Error("no Link case");
    const dialog = await link.open(context);
    // Read once the box has settled (anti-pattern 19): a dialog opens zooming in from 95%, so a
    // read during it is up to 5% short, as one on a slow macOS runner was (260 for 274, #1964).
    const height = async () => Math.round((await settled(dialog, "the Link dialog")).height);
    const choose = async (kind: string) => {
      await dialog.getByRole("radio", { name: kind, exact: true }).click();
      await expect(dialog.getByRole("radio", { name: kind, exact: true })).toBeChecked();
    };
    // Opened on Page, the tallest: what it keeps.
    const kept = await height();
    expect(kept).toBeGreaterThan(0);
    const kinds = ["Email", "Phone", "Web address", "File", "Page"];
    // Resized on a shorter type (Email), then back on the tallest (Page): neither resize loses it,
    // so no type shows it shorter or taller after.
    for (const [before, size] of [
      ["Email", round],
      ["Page", opened],
    ] as const) {
      await choose(before);
      await sizeWindow(app, page, size);
      for (const kind of kinds) {
        await choose(kind);
        expect(await height(), `resized on ${before}, then ${kind}`).toBe(kept);
      }
    }
  },
);
