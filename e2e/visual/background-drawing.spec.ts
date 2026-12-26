import { expect, test } from "@playwright/test";

/** A page far taller than its window, so that the browser has tiles to draw ahead of time. */
const TALL = Array.from(
  { length: 400 },
  (_, row) => `<p style="height:90px;background:hsl(${row * 7} 60% 70%)">Row ${row}</p>`,
).join("");

// Chromium draws tiles in two jobs, a normal one and a background one, and the background one can
// leave a page waiting for ever (#2897). playwright.visual.config.ts turns it off with a switch,
// which Chromium would ignore without a word if it were renamed: so this looks at which jobs ran.
test("draws nothing in the background job that can hang a page (#2897)", async ({
  browser,
  page,
}) => {
  const session = await browser.newBrowserCDPSession();
  /** The lines of Chromium's `categorized_worker_pool.cc` that started a drawing job: one a job. */
  const jobs = new Set<string>();
  session.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value) {
      const text = JSON.stringify(event);
      if (!text.includes("categorized_worker_pool.cc")) continue;
      const line = /"src_line":(\d+)/.exec(text)?.[1];
      if (line !== undefined) jobs.add(line);
    }
  });
  const complete = new Promise<void>((resolve) => {
    session.once("Tracing.tracingComplete", () => resolve());
  });
  await session.send("Tracing.start", {
    transferMode: "ReportEvents",
    traceConfig: { includedCategories: ["toplevel"] },
  });
  for (let load = 0; load < 3; load++) {
    await page.setContent(TALL);
    for (let step = 1; step <= 5; step++) {
      await page.evaluate((top) => window.scrollTo(0, top), step * 1_500);
      await page.screenshot();
    }
  }
  await session.send("Tracing.end");
  await complete;
  // One line: the normal job, which also shows that the trace names the jobs. Two: both ran.
  expect([...jobs]).toHaveLength(1);
});
