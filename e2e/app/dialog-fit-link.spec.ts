import { expect } from "@playwright/test";
import { CASES } from "./dialog-fit/cases.js";
import { ROUNDS } from "./dialog-fit/rounds.js";
import { readyForRound, seedSite } from "./dialog-fit/run.js";
import { sizeWindow } from "./fits.js";
import { settled } from "./settled.js";
import { test as fixture } from "./test.js";

// The Link dialog's height through a resize (#1715), on dialog-fit's seeded site and its Link
// case: moved out of dialog-fit.spec.ts when its rounds became a file each (#2739).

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
    const context = { app, page, window: "editor", round: opened } as const;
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
