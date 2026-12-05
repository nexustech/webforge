import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, test } from "@playwright/test";
import { ProjectStore } from "@webforge/storage";
import { OPEN_WAIT } from "../app/budget.js";
import { launchDesktopApp, waitForCanvas } from "../app/launch.js";

// The version saved before an opening's first change that asks nothing (4.6, #1949), architecture
// §10: the time from a theme colour chosen to the change made, which waits while Version History
// saves a version of the site through main (its last changes, a picture of the canvas, the version
// itself). The median of five openings, each in a freshly launched app, as its first change is
// the one that waits.
//
// Reported, not failed, until a week of CI's medians says where it sits (#1949's critique):
// over §10's 1 s, it's noted on the run. Measured on CI's runners only, never on a shared machine.

/**
 * §10's budget: what UR-2 takes as the limit before a person's flow breaks, and the busy state's
 * delay.
 */
const BUDGET_MS = 1_000;
const OPENINGS = 5;

/** The median of `values`. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.POSITIVE_INFINITY;
}

// Not in test-results/: Playwright empties that folder at the start of every run.
const RESULTS = join(import.meta.dirname, "../perf-results/version-before-change.json");

let dir: string;
let app: ElectronApplication | undefined;

test.beforeAll(() => {
  rmSync(RESULTS, { force: true });
});

test.afterEach(async () => {
  await app?.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test(`an opening's first theme change, made once its version is saved (§10, ${BUDGET_MS} ms)`, async () => {
  dir = mkdtempSync(join(tmpdir(), "webforge-version-first-"));
  const times: number[] = [];
  for (let opening = 0; opening < OPENINGS; opening += 1) {
    // A new site each time, so each opening's first change saves a version.
    const sitePath = join(dir, `Site ${opening}.wforge`);
    ProjectStore.create(sitePath, { name: "Site" }).close();
    app = await launchDesktopApp({ args: [sitePath] });
    const page = await app.firstWindow();
    await waitForCanvas(page);
    await page
      .getByRole("region", { name: "Right panels" })
      .getByRole("tab", { name: "Theme", exact: true })
      .click();
    await expect(page.getByRole("heading", { name: "Theme: Light" })).toBeVisible();
    // The Brand colour, typed in the picker and chosen with Done: timed from Done to the theme
    // being the person's own.
    await page
      .locator('[data-field="color.primary"]')
      .getByRole("button", { name: "Brand" })
      .click();
    const code = page.getByRole("dialog", { name: "Colour picker" }).getByRole("textbox", {
      name: "Hex code",
    });
    await code.fill(`#${(0x30_60_a0 + opening * 0x10).toString(16)}`);
    await code.press("Enter");
    const started = Date.now();
    await page
      .getByRole("dialog", { name: "Colour picker" })
      .getByRole("button", { name: "Done", exact: true })
      .click();
    await expect(page.getByRole("heading", { name: "Theme: Light (yours)" })).toBeVisible({
      timeout: OPEN_WAIT,
    });
    times.push(Date.now() - started);
    await app.close();
    app = undefined;
  }
  const result = { budgetMs: BUDGET_MS, medianMs: median(times), times };
  mkdirSync(join(import.meta.dirname, "../perf-results"), { recursive: true });
  writeFileSync(RESULTS, `${JSON.stringify(result, null, 2)}\n`);
  console.log(
    `An opening's first theme change, made once its version is saved: median ${result.medianMs} ms (§10's ${BUDGET_MS} ms, reported)`,
    times,
  );
  if (result.medianMs >= BUDGET_MS) {
    const description = `An opening's first theme change took ${result.medianMs} ms (median of ${OPENINGS}) to be made, waiting for its version; §10's budget is ${BUDGET_MS} ms`;
    test.info().annotations.push({ type: "over budget", description });
    console.log(`Over budget: ${description}`);
  }
});
