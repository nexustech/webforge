import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { countNodes, largePage } from "@webforge/test-utils";
import { holdToBudget, OPEN_WAIT } from "../app/budget.js";
import { editor } from "../app/editor.js";
import { launchDesktopApp, waitForCanvas } from "../app/launch.js";
import { chooseFromMenu } from "../app/menus.js";

// Large-page performance check (spec/04 item 0.4, ADR 0007). Runs against a `--mode perf` build:
// `pnpm e2e:perf` from the repository root. Budgets: architecture §10 (keystroke and drag to canvas
// update < 16 ms), U7 ("instant" undo, taken as < 100 ms), and a drag's own, set in 5.1. Misses are recorded, not hidden:
// each figure goes through `holdToBudget`, which fails softly on Windows and Linux, so measuring
// goes on and the report is complete, and on macOS reports only (#2386).

const SECTIONS = 25;
const QUESTIONS = 4;
const HISTORY_STEPS = 50;
const FRAME_BUDGET_MS = 16;
const INSTANT_MS = 100;
/**
 * How many times undo and redo are each timed: enough that their p95 isn't simply the slowest run,
 * which one garbage collection or one slow frame on a CI runner decides (#1621).
 */
const UNDO_RUNS = 30;
/** How many times each Undo History jump is timed, its median held to the budget (#1621). */
const JUMP_RUNS = 5;
/**
 * A drag's budget, set from CI's Windows and macOS runners in 5.1 and tightened by #786 (ADR 0007's
 * addenda): no long task over 250 ms while dragging, and the move recorded within 1 s of the drop.
 * §10's "no dropped frames" is still missed on a page this large: since our Puck patch's items 8
 * and 9, the draggables no longer draw again as a drag starts and ends, but the style and layout
 * passes the drag library's hit-testing forces on each move remain. How many long tasks a drag
 * has is reported, not asserted.
 */
const DRAG_LONGEST_TASK_MS = 250;
/** Typing on the large page: no long task over 120 ms (5.1, from CI's runners; ADR 0007). */
const TYPING_LONGEST_TASK_MS = 120;
const DROP_RECORDED_MS = 1_000;
/** A theme look's redraw: no long task over 200 ms (#727's targets, set in 5.1; ADR 0007). */
const REDRAW_LONGEST_TASK_MS = 200;

type PerfWindow = Window & {
  __webforgePerf?: {
    loadPage(page: unknown): void;
    addSteps(count: number): void;
    toggleHeadingLook(): void;
  };
};

let app: ElectronApplication;
let page: Page;
const results: Record<string, unknown> = {};

const canvasFrame = () => page.frameLocator(".editor__canvas iframe");
const p = (values: number[], q: number) =>
  [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(q * values.length))] ??
  0;
const summary = (values: number[]) => ({
  runs: values.length,
  p50: Math.round(p(values, 0.5)),
  p95: Math.round(p(values, 0.95)),
  max: Math.round(Math.max(...values)),
});

/**
 * Watches the window and the canvas iframe for long tasks (> 50 ms) and for slow keydowns
 * (Event Timing reports only events of 16 ms or more). For each keydown it records:
 * - `keydown`: the full duration up to the next painted frame (includes Chromium's own pipeline);
 * - `processing`: the time our handlers ran (processingEnd − processingStart), which is what the
 *   one-frame budget (§10) is about.
 */
async function startObservers(): Promise<void> {
  await page.evaluate(() => {
    // The canvas iframe has its own realm, so use each window's own PerformanceObserver.
    type Recorder = { __perf?: unknown; __perfObservers?: PerformanceObserver[] };
    const record = (target: Window, longTasks: boolean) => {
      // Called again after the large page loads: stop the previous observers first.
      const recorder = target as unknown as Recorder;
      for (const observer of recorder.__perfObservers ?? []) observer.disconnect();
      recorder.__perfObservers = [];
      const store = {
        longtask: [] as number[],
        keydown: [] as number[],
        processing: [] as number[],
      };
      recorder.__perf = store;
      const Observer = (target as unknown as typeof globalThis).PerformanceObserver;
      if (longTasks) {
        const observer = new Observer((list) => {
          for (const entry of list.getEntries()) store.longtask.push(entry.duration);
        });
        observer.observe({ type: "longtask" });
        recorder.__perfObservers.push(observer);
      }
      const events = new Observer((list) => {
        for (const entry of list.getEntries() as PerformanceEventTiming[]) {
          if (entry.name === "keydown") {
            store.keydown.push(entry.duration);
            store.processing.push(entry.processingEnd - entry.processingStart);
          }
        }
      });
      events.observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
      recorder.__perfObservers.push(events);
    };
    // Both windows share one main thread: observe long tasks in the app window only, or each
    // would be counted twice.
    record(window, true);
    const frame = document.querySelector<HTMLIFrameElement>(".editor__canvas iframe");
    if (frame?.contentWindow) record(frame.contentWindow, false);
  });
}

type Observed = { longTasks: number[]; keydown: number[]; processing: number[] };

/** Collects and resets what the observers saw since {@link startObservers}. */
async function takeObserved(): Promise<Observed> {
  return page.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>(".editor__canvas iframe");
    const stores = [window, frame?.contentWindow].map(
      (target) => (target as unknown as { __perf?: Record<string, number[]> } | null)?.__perf,
    );
    const take = (key: string) =>
      stores.flatMap((store) => (store?.[key] ?? []).splice(0)).map((d) => Math.round(d));
    return {
      longTasks: take("longtask"),
      keydown: take("keydown"),
      processing: take("processing"),
    };
  });
}

/**
 * Clicks `selector` in the app window `runs` times and measures, each time, how long until the
 * canvas DOM changed and the next frame was painted.
 */
async function timeClicks(selector: string, runs: number): Promise<number[]> {
  return page.evaluate(
    async ({ selector: target, runs: count, wait }) => {
      const frame = document.querySelector<HTMLIFrameElement>(".editor__canvas iframe");
      const doc = frame?.contentDocument;
      if (!doc) throw new Error("No canvas");
      const times: number[] = [];
      for (let i = 0; i < count; i++) {
        const button = document.querySelector<HTMLElement>(target);
        if (!button) throw new Error(`Missing ${target}`);
        const changed = new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            observer.disconnect();
            reject(new Error("Canvas did not change"));
          }, wait);
          // Only changes to the page itself count, not Puck's overlays (outlines, drop zones).
          const observer = new MutationObserver((mutations) => {
            const onPage = mutations.some((m) => {
              // A text change targets a Text node; look from its element.
              const element =
                m.target.nodeType === Node.ELEMENT_NODE ? m.target : m.target.parentNode;
              return (element as Element | null)?.closest(".site-section") != null;
            });
            if (!onPage) return;
            observer.disconnect();
            clearTimeout(timer);
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          });
          observer.observe(doc.body, { subtree: true, childList: true, characterData: true });
        });
        const start = performance.now();
        button.click();
        await changed;
        times.push(performance.now() - start);
      }
      return times;
    },
    // Far past any budget, so a slow run fails on its figures, never on this wait (ADR 0014).
    { selector, runs, wait: OPEN_WAIT },
  );
}

/**
 * Toggles the theme's look for Heading `runs` times and measures, each time, how long until the
 * canvas's first heading shows it (italic, or not again) in a painted frame: the whole page drawn
 * again, as any change to what the canvas renders with makes it (A25). Looked for frame by frame,
 * in the canvas as it is then, since drawing the page again may replace what was there.
 */
async function timeLookChanges(runs: number): Promise<number[]> {
  return page.evaluate(
    async ({ count, wait }) => {
      const hooks = (window as PerfWindow).__webforgePerf;
      if (!hooks) throw new Error("No perf hooks");
      const italic = () =>
        document
          .querySelector<HTMLIFrameElement>(".editor__canvas iframe")
          ?.contentDocument?.querySelector(".site-section :is(h1, h2, h3, h4, h5, h6)")
          ?.classList.contains("italic!");
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const times: number[] = [];
      for (let i = 0; i < count; i++) {
        const wanted = italic() !== true;
        const start = performance.now();
        hooks.toggleHeadingLook();
        while (italic() !== wanted) {
          // Over 3 s at worst on a busy machine (ADR 0007).
          if (performance.now() - start > wait) throw new Error("Canvas did not change");
          await frame();
        }
        // Shown in the next frame painted.
        await frame();
        times.push(performance.now() - start);
      }
      return times;
    },
    { count: runs, wait: OPEN_WAIT },
  );
}

test.beforeAll(async () => {
  app = await launchDesktopApp({ motion: true });
  page = await app.firstWindow();
  await page.waitForFunction(() => (window as PerfWindow).__webforgePerf !== undefined, null, {
    timeout: OPEN_WAIT,
  });
  // The drag and history steps read the Undo History panel (1.25), opened as a person does, from
  // the View menu (#1165): wherever the panels put it, as the left column can be a strip of icons
  // on a smaller screen (#1166), as on macOS' runner (#1337).
  await chooseFromMenu(app, page, "View", "Undo History");
  await expect(page.getByRole("list", { name: "Undo History" })).toBeVisible();
});

test.afterAll(async () => {
  results.machine = {
    platform: process.platform,
    cpu: cpus()[0]?.model,
    cores: cpus().length,
    memoryGb: Math.round(totalmem() / 2 ** 30),
  };
  // Not in test-results/: Playwright empties that folder at the start of every run.
  const dir = join(import.meta.dirname, "../perf-results");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "large-page.json"), `${JSON.stringify(results, null, 2)}\n`);
  console.log(JSON.stringify(results, null, 2));
  await app.close();
});

/** Types `text` into an inline heading and returns what the observers saw meanwhile. */
async function typeInto(heading: Locator, text: string) {
  await heading.click();
  await page.keyboard.press("End");
  await takeObserved();
  await page.keyboard.type(text, { delay: 60 });
  await expect(heading).toContainText(text.trim());
  const observed = await takeObserved();
  // Leave the text, as clicking elsewhere would (the title bar is a drag region since #110).
  await heading.blur();
  // Keydowns faster than 16 ms are not reported by Event Timing; they count as within budget.
  const orZero = (values: number[]) => (values.length > 0 ? values : [0]);
  return {
    keystrokes: text.length,
    keydownToPaint: { ...summary(orZero(observed.keydown)), reported: observed.keydown.length },
    processing: summary(orZero(observed.processing)),
    overBudget: observed.processing.filter((d) => d > FRAME_BUDGET_MS).length,
    longTasks: observed.longTasks,
  };
}

// One test with steps: every measurement runs and is recorded even when an earlier one misses its
// budget (`holdToBudget` fails softly), which a serial suite would skip.
test("a page with 200+ elements against the editing budgets", async () => {
  const typed = " and some more words typed one by one";

  await test.step("baseline: typing on the small starter page", async () => {
    // The site CSS changes the layout when it arrives (1.12); measure with the final one.
    await waitForCanvas(page);
    await startObservers();
    results.typingStarterPage = await typeInto(
      canvasFrame().locator(".site-heading [contenteditable]").first(),
      typed,
    );
  });

  await test.step("load the large page into the canvas", async () => {
    const big = largePage({ sections: SECTIONS, questionsPerSection: QUESTIONS });
    const start = Date.now();
    await page.evaluate((doc) => (window as PerfWindow).__webforgePerf?.loadPage(doc), big);
    await expect(canvasFrame().locator(".site-section")).toHaveCount(SECTIONS, {
      timeout: OPEN_WAIT,
    });
    results.load = { nodes: countNodes(big), ms: Date.now() - start };
    // The FAQs bring new classes: wait for the recompiled site CSS (daisyUI's collapse).
    await expect
      .poll(
        () =>
          canvasFrame()
            .locator("style[data-webforge-site-css]")
            .evaluate((style) => style.textContent ?? ""),
        { timeout: OPEN_WAIT },
      )
      .toContain(".collapse");
    await startObservers();
  });

  await test.step("typing in a heading: within a frame per keystroke (§10)", async () => {
    const typing = await typeInto(
      canvasFrame().locator(".site-section").last().locator(".site-heading [contenteditable]"),
      typed,
    );
    results.typing = typing;
    holdToBudget(typing.overBudget, 1, "keystrokes whose handlers took over a frame");
    // ADR 0007's target after 1.27 was no long task at all. On macOS' runner a run sometimes has
    // one or two of 54–102 ms among 37 keystrokes while the handlers stay within the frame, so the
    // budget set from the runners in 5.1 is none over 120 ms.
    holdToBudget(
      Math.max(0, ...typing.longTasks),
      TYPING_LONGEST_TASK_MS,
      "the longest task while typing (ms)",
    );
  });

  await test.step("dragging an element: one smooth step (§10)", async () => {
    const section = canvasFrame().locator(".site-section").nth(1);
    // Typing at the bottom of the page left the canvas scrolled away from this section.
    await section.scrollIntoViewIfNeeded();
    const from = await section.locator(".site-heading").boundingBox();
    const to = await section.locator(".site-text").last().boundingBox();
    if (from === null || to === null) throw new Error("Drag source or target not visible");
    await takeObserved();

    const start = Date.now();
    // Pressed past the end of the heading's text: pressing on the text selects it instead.
    const grab = { x: from.x + from.width * 0.97, y: from.y + from.height / 2 };
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x + 10, grab.y + 10, { steps: 5 });
    // Just inside the text's lower edge, which is a drop target whatever the Section's padding.
    await page.mouse.move(to.x + to.width / 2, to.y + to.height - 3, { steps: 25 });
    const dropped = Date.now();
    await page.mouse.up();
    await expect(page.locator(".undo-history__step").first()).toHaveText("Moved Heading");
    const recordedMs = Date.now() - dropped;
    const observed = await takeObserved();

    const longestMs = Math.round(Math.max(0, ...observed.longTasks));
    results.drag = { totalMs: Date.now() - start, recordedMs, longestMs, ...observed };
    holdToBudget(longestMs, DRAG_LONGEST_TASK_MS, "the longest task while dragging (ms)");
    holdToBudget(recordedMs, DROP_RECORDED_MS, "the move recorded after the drop (ms)");
  });

  await test.step("a theme look changed: the whole page drawn again (A25)", async () => {
    await takeObserved();
    const times = await timeLookChanges(10);
    const observed = await takeObserved();
    // #727's targets, set as the budget in 5.1 from CI's runners (p50 33–34 ms, no long task):
    // within U7's 100 ms at p50, and no long task over 200 ms (ADR 0007).
    const redraw = summary(times);
    results.redraw = { ...redraw, longTasks: observed.longTasks };
    holdToBudget(redraw.p50, INSTANT_MS, "a theme look's redraw, p50 (ms)");
    holdToBudget(
      Math.max(0, ...observed.longTasks),
      REDRAW_LONGEST_TASK_MS,
      "the longest task while redrawing (ms)",
    );
  });

  await test.step("a theme colour dragged: shown on the canvas as it moves (5.30, OL-18)", async () => {
    const rightPanels = editor(page).right;
    // The tab shown before, shown again after, so the steps after this one measure as before.
    // The column's own tabs come first; a panel in it may have tabs of its own. None when the
    // column is a strip of icons, as on macOS' smaller screen (#1166, #1337).
    const selected = rightPanels.getByRole("tab", { selected: true }).first();
    const shownTab = (await selected.count()) > 0 ? await selected.textContent() : null;
    // Site › Show Theme Tab: the Theme tab wherever the panels put it.
    await chooseFromMenu(app, page, "Site", "Show Theme Tab");
    await page
      .locator('[data-field="color.primary"]')
      .getByRole("button", { name: "Brand" })
      .click();
    const area = page.getByRole("slider", { name: "Saturation and brightness" });
    const box = await area.boundingBox();
    if (box === null) throw new Error("The colour picker's area isn't shown");
    // A <style>'s text isn't drawn, so its textContent is read, not its text.
    const preview = () =>
      canvasFrame()
        .locator("style[data-webforge-theme-preview]")
        .evaluate((style) => style.textContent ?? "");
    await takeObserved();

    // Across the area and back, as a person tries colours: each step shown with no compile.
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.6, { steps: 30 });
    await expect.poll(preview).toContain("--color-primary");
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4, { steps: 30 });
    await page.mouse.up();
    const observed = await takeObserved();
    // Escape: the theme as it was, and no step.
    await page.keyboard.press("Escape");
    await expect.poll(preview).toBe("");
    if (shownTab !== null) {
      await rightPanels.getByRole("tab", { name: shownTab.trim(), exact: true }).click();
    }

    const longestMs = Math.round(Math.max(0, ...observed.longTasks));
    results.themeColourDrag = { longestMs, ...observed };
    // Held to typing's budget (ADR 0007): what a person does continuously, frame by frame.
    holdToBudget(
      longestMs,
      TYPING_LONGEST_TASK_MS,
      "the longest task while dragging a theme colour (ms)",
    );
  });

  await test.step("undo, redo and jumps: instant (U7)", async () => {
    const before = await page.locator(".undo-history__step").count();
    await page.evaluate(
      (count) => (window as PerfWindow).__webforgePerf?.addSteps(count),
      HISTORY_STEPS,
    );
    await expect(page.locator(".undo-history__step")).toHaveCount(before + HISTORY_STEPS);

    // The title bar's Undo and Redo (#110), each run fewer times than there are steps.
    const undo = await timeClicks('[data-slot="title-bar"] button[aria-label="Undo"]', UNDO_RUNS);
    const redo = await timeClicks('[data-slot="title-bar"] button[aria-label="Redo"]', UNDO_RUNS);
    // Each jump goes to the other end, so each one changes the canvas: start, end, start, end…
    const jumpToStart: number[] = [];
    const jumpToEnd: number[] = [];
    for (let run = 0; run < JUMP_RUNS; run++) {
      jumpToStart.push(...(await timeClicks("li:last-child > .undo-history__step", 1)));
      jumpToEnd.push(...(await timeClicks("li:first-child > .undo-history__step", 1)));
    }

    results.history = {
      steps: HISTORY_STEPS,
      undo: summary(undo),
      redo: summary(redo),
      jumpToStart: summary(jumpToStart),
      jumpToEnd: summary(jumpToEnd),
    };
    holdToBudget(p(undo, 0.95), INSTANT_MS, "undo p95 (ms)");
    holdToBudget(p(redo, 0.95), INSTANT_MS, "redo p95 (ms)");
    // The median of each jump's runs: one slow run on a runner doesn't decide it (#1621).
    holdToBudget(p(jumpToStart, 0.5), INSTANT_MS, "jump to the start, median (ms)");
    holdToBudget(p(jumpToEnd, 0.5), INSTANT_MS, "jump to the end, median (ms)");
  });

  await test.step("memory", async () => {
    const heapMb = await page.evaluate(() => {
      const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      return memory === undefined ? null : Math.round(memory.usedJSHeapSize / 2 ** 20);
    });
    const rendererMb = await app.evaluate(({ app: electronApp, BrowserWindow }) => {
      const pid = BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId();
      const metric = electronApp.getAppMetrics().find((m) => m.pid === pid);
      return metric === undefined ? null : Math.round(metric.memory.workingSetSize / 1024);
    });
    results.memory = { jsHeapMb: heapMb, rendererWorkingSetMb: rendererMb };
  });
});
