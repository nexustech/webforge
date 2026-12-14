import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { sideTab } from "../app/editor.js";
import { launchDesktopApp, waitForCanvas } from "../app/launch.js";

// Add Page › Blog holds the window while it adds the Blog and shows its first post (#2488): one long
// task, inside the click. Its click and its longest task are measured at full speed and with the
// renderer slowed six times, where the cost shows (#2481: over 10 s once on a slow Windows runner).
// Recorded for now: the targets come from CI's figures, before the fix (#2488). Each run is logged
// as well as the medians: one job's figures swing by a fifth or more from runner to runner.

/** How many times each speed is measured: the median is kept, as one slow run isn't the app's. */
const RUNS = 7;

// Not in test-results/: Playwright empties that folder at the start of every run.
const RESULTS = join(import.meta.dirname, "../perf-results/add-blog.json");

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  // A failed run leaves no figures behind to be read as this one's.
  rmSync(RESULTS, { force: true });
  app = await launchDesktopApp({ motion: true });
  page = await app.firstWindow();
  await waitForCanvas(page);
  // The renderer's long tasks, from now on: what the click holds the window for.
  await page.evaluate(() => {
    const seen: number[] = [];
    (window as unknown as { __blogLongTasks: number[] }).__blogLongTasks = seen;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) seen.push(Math.round(entry.duration));
    }).observe({ type: "longtask" });
  });
});

test.afterAll(async () => {
  await app?.close();
});

/** The median of `values`. */
const median = (values: readonly number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/**
 * Adds a Blog from Add Page and waits for its first post; returns how long the click took and the
 * longest task since it began. Undo takes the Blog away again, for the next run.
 */
async function addBlog(): Promise<{ readonly clickMs: number; readonly longestMs: number }> {
  await (await sideTab(page, "Right", "Site")).getByRole("button", { name: "Add Page" }).click();
  const blog = page.getByRole("menuitem", { name: "Blog", exact: true });
  await expect(blog).toBeVisible();
  // Playwright's waits for the menu's opening animation, outside the clock: the trial click returns
  // once the item stands still and takes the pointer. The timed click still checks it again (a
  // frame or two, more when slowed), so its time is the click's and those checks'.
  await blog.click({ trial: true, timeout: 60_000 });
  await page.evaluate(() => {
    (window as unknown as { __blogLongTasks: number[] }).__blogLongTasks.length = 0;
  });
  const started = Date.now();
  await blog.click({ timeout: 60_000 });
  const clickMs = Date.now() - started;
  // Its first post shown, which can switch the column to another tab: the Site tab again.
  const post = (await sideTab(page, "Right", "Site"))
    .getByRole("list", { name: "Pages" })
    .getByRole("button", { name: /^Our first post/ })
    .first();
  await expect(post).toHaveAttribute("aria-current", "page", { timeout: 60_000 });
  // The tasks after the click too, as the post's page is drawn: until the renderer is idle.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestIdleCallback(() => resolve(), { timeout: 10_000 });
      }),
  );
  const tasks = await page.evaluate(
    () => (window as unknown as { __blogLongTasks: number[] }).__blogLongTasks,
  );
  await page.keyboard.press("ControlOrMeta+z");
  // In the Site tab again, so a list hidden behind another tab can't pass for an undone one.
  await sideTab(page, "Right", "Site");
  await expect(post).toHaveCount(0, { timeout: 60_000 });
  return { clickMs, longestMs: Math.max(0, ...tasks) };
}

test("adds a Blog, measured at full speed and with the renderer slowed six times (#2488)", async () => {
  test.setTimeout(10 * 60_000);
  const results: Record<string, { clickMs: number; longestMs: number }> = {};
  const session = await page.context().newCDPSession(page);
  for (const rate of [1, 6]) {
    await session.send("Emulation.setCPUThrottlingRate", { rate });
    const runs = [];
    for (let run = 0; run < RUNS; run++) {
      const measured = await addBlog();
      runs.push(measured);
      console.log(
        `Add Page › Blog at x${rate}, run ${run + 1}: the click ${measured.clickMs} ms, its longest task ${measured.longestMs} ms`,
      );
    }
    results[`x${rate}`] = {
      clickMs: median(runs.map((each) => each.clickMs)),
      longestMs: median(runs.map((each) => each.longestMs)),
    };
  }
  await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  mkdirSync(join(RESULTS, ".."), { recursive: true });
  writeFileSync(RESULTS, `${JSON.stringify(results, null, 2)}\n`);
  console.log(
    `Add Page › Blog: at x1 the click ${results.x1?.clickMs} ms, its longest task ${results.x1?.longestMs} ms; at x6 the click ${results.x6?.clickMs} ms, its longest task ${results.x6?.longestMs} ms (medians of ${RUNS})`,
  );
});
