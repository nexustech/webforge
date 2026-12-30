import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  expectMedianWithin,
  expectWorkWithin,
  measureWork,
  OPEN_WAIT,
  openBudget,
  openMedianBudgetMs,
  type Work,
} from "./budget.js";
import { canvasAxe } from "./canvas-axe.js";
import { editor } from "./editor.js";
import { APP_START_TIMEOUT_MS, launchDesktopApp, removeWhenFree } from "./launch.js";
import { stubFileDialogs } from "./sites.js";
import { stepsSince } from "./steps.js";
import { createFromTemplate, TEMPLATES } from "./templates.js";
import { expect, test } from "./test.js";

// The templates of 2.15a and 2.15b, made from New Site (F-SITE-1): each opens, with its photos,
// and its home page passes axe on the canvas, what the editor adds to it included. The opening is
// checked by its CPU time and a loose wall-clock backstop; its 3 s by `pnpm e2e:perf` on a quiet
// machine (ADR 0014).

/** The folder each test's site is saved in. */
let dir: string;
/** Each opening's wall-clock time, for their median (#569). */
const openings: number[] = [];

// Each test's app, the fixture's (test.ts), starts with no site, at Get started.
test.use({ launch: { site: false } });

// A first opening on each worker, untimed, before the timed ones (#1595): a fresh runner's first
// launch pays a one-time cost, the system's not the app's (each test has its own user data),
// which on macOS made the first opening up to 3.6 times the rest's median and once missed its
// 6 s backstop. The openings timed then are each template's as a person opens it, warm.
test.beforeAll(async () => {
  test.setTimeout(2 * 60_000);
  const warm = mkdtempSync(join(tmpdir(), "webforge-templates-warm-"));
  const first = TEMPLATES[0];
  if (first === undefined) throw new Error("No templates");
  const warmApp = await launchDesktopApp({ userDataDir: join(warm, "user-data"), site: false });
  try {
    const page = await warmApp.firstWindow();
    await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
      timeout: APP_START_TIMEOUT_MS,
    });
    await stubFileDialogs(warmApp, join(warm, "Site.wforge"));
    await createFromTemplate(page, first);
    await expect(editor(page).canvas.locator("h1", { hasText: first.heading })).toBeVisible({
      timeout: OPEN_WAIT,
    });
  } finally {
    await warmApp.close();
    void removeWhenFree(warm);
  }
});

test.beforeEach(({ folder }) => {
  // The fixture's folder (test.ts), removed once the app has closed (#2342).
  dir = folder;
});

// A wait added to every opening, which Windows' backstop lets through (#561, #569).
test.afterAll(() => {
  expectMedianWithin(openings, openMedianBudgetMs(), "Opening the templates' sites");
});

for (const template of TEMPLATES) {
  test(`makes a ${template.title} site within its opening budget, accessible on the canvas (2.15)`, async ({
    app,
    page,
  }) => {
    await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
      timeout: APP_START_TIMEOUT_MS,
    });
    await stubFileDialogs(app, join(dir, "Site.wforge"));

    let opened: (() => Promise<Work>) | undefined;
    let pressed = 0;
    await createFromTemplate(page, template, async () => {
      opened = await measureWork(app);
      pressed = Date.now();
    });
    const canvas = editor(page).canvas;
    // A stall past the wait says where it was too (#1560).
    await expect(canvas.locator("h1", { hasText: template.heading }))
      .toBeVisible({ timeout: OPEN_WAIT })
      .catch(async (error: unknown) => {
        const said = error instanceof Error ? error.message : String(error);
        throw new Error(`${said}\n${await stepsSince(app, pressed)}`);
      });
    if (opened === undefined) throw new Error("Not measured");
    const work = await opened();
    openings.push(work.wallMs);
    // Every opening's steps, beside its [work] line: a wait within a backstop shows too, as one of
    // about 4.5 s did on Windows, whose backstop is 30 s (#1560).
    console.log(`[steps] ${template.title}: ${await stepsSince(app, pressed)}`);
    // Over its budget, judged again against the runner as it is then (#1466). A miss names each
    // step main timed after Create, so a wait shows where it was (#1560).
    await expectWorkWithin(work, await openBudget(app), `Opening the ${template.title} site`, () =>
      openBudget(app, { fresh: true }),
    ).catch(async (error: unknown) => {
      const said = error instanceof Error ? error.message : String(error);
      throw new Error(`${said}\n${await stepsSince(app, pressed)}`);
    });
    await expect(canvas.locator("main img, section img").first()).not.toHaveJSProperty(
      "naturalWidth",
      0,
    );

    const results = await canvasAxe(page);
    // Repair's and Launch's home pages have a Steps section, whose list the canvas's own wrappers
    // break up (#3054): those two rules are left out for them, and nothing else.
    const known = ["Repair", "Launch"].includes(template.title) ? ["list", "listitem"] : [];
    expect(
      results.violations
        .filter(({ id }) => !known.includes(id))
        .map((violation) => `${violation.id}: ${violation.help} (${violation.targets.join(", ")})`),
    ).toEqual([]);
    expect(results.passes).toBeGreaterThan(5);
  });
}
