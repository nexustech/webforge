import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { shortLimit } from "@webforge/test-run/limits";
import { crashReportFiles, crashReportLines } from "../app-output.js";
import { APP_START_TIMEOUT_MS, type WebforgeApp } from "./launch.js";
import type { RendererWindow } from "./sites.js";
import { expect, test as fixture, writeSite } from "./test.js";

// Local crash reports (F-SITE-7): a crash or uncaught error leaves a JSON report in the user-data
// folder, with no site content or paths, and nothing is sent anywhere.

const SECRET = "Secret Bakery 4711";

let dir: string;
let userData: string;

/** Writes a site whose name and home page's title are {@link SECRET} to `sitePath` (test.ts). */
function writeSecretSite(sitePath: string): void {
  writeSite(sitePath, {
    name: SECRET,
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.title = SECRET;
    },
  });
}

/**
 * The fixture (test.ts), each test's app started with a site whose name and text are
 * {@link SECRET}, and user data, in the test's folder, which the fixture removes once the app has
 * closed: the reports must name neither.
 */
const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    dir = folder;
    userData = join(folder, "user-data");
    const sitePath = join(folder, `${SECRET}.wforge`);
    writeSecretSite(sitePath);
    await use({ ...launch, userDataDir: userData, args: [...(launch.args ?? []), sitePath] });
  },
});

/** Waits for `app`'s editor to show, as it opens the secret site. */
async function editorShown(app: WebforgeApp): Promise<void> {
  // The editor's first screen, which a busy machine took 8.5 s to draw (#1099).
  await expect((await app.firstWindow()).getByRole("banner")).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
}

/**
 * "whole" when `text` is a whole report, JSON that parses (a file can be read while being written),
 * or else how long it is so far. Never the text itself, which could hold the site's.
 */
function wholeness(text: string): string {
  try {
    JSON.parse(text);
    return "whole";
  } catch {
    return `${text.length} characters, not yet JSON`;
  }
}

/** The single report that appears, checked to hold none of the site's text or paths. */
async function onlyReport(): Promise<{ name: string; report: Record<string, unknown> }> {
  const reports = () => crashReportFiles(userData);
  await expect.poll(reports).toHaveLength(1);
  const [path = ""] = reports();
  const name = basename(path);
  // The finished report, not just its file.
  const read = () => readFileSync(path, "utf8");
  await expect.poll(() => wholeness(read())).toBe("whole");
  const text = read();
  expect(text).not.toContain("4711");
  expect(text).not.toContain("Secret");
  expect(text).not.toContain(dir);
  const report = JSON.parse(text);
  // As a test that expects no report shows it (#2943).
  expect(crashReportLines(userData)).toEqual([
    expect.stringContaining(`${name}: ${report.process} ${report.kind}`),
  ]);
  return { name, report };
}

test("an unhandled error in the main process leaves a report without its message", async ({
  app,
}) => {
  await editorShown(app);

  // A rejection whose message quotes the site, as a bug handling its content could.
  await app.evaluate((_electron, text) => {
    void Promise.reject(new Error(`Could not save "${text}"`));
  }, SECRET);

  const { name, report } = await onlyReport();
  expect(name).toMatch(/^crash-\d{8}-\d{6}-main\.json$/);
  expect(report).toMatchObject({
    process: "main",
    kind: "unhandled-rejection",
    error: { name: "Error" },
  });
});

test("an error a timer throws in the window leaves a report without its message", async ({
  app,
}) => {
  await editorShown(app);

  // As the canvas's history handlers report a handler's error, on a tick of its own once all have
  // run (reportLater, packages/errors/src/run-each.ts): the window's error reporting must catch it.
  // This shows where such an error lands, not reportLater itself, which run-each.test.ts tests: the
  // engine runs in the editor window, so its setTimeout is this one. Its message quotes the site,
  // as a bug handling its content could.
  const window = await app.firstWindow();
  await window.evaluate((text) => {
    setTimeout(() => {
      throw new Error(`Could not undo "${text}"`);
    }, 0);
  }, SECRET);

  const { name, report } = await onlyReport();
  expect(name).toMatch(/^crash-\d{8}-\d{6}-renderer\.json$/);
  expect(report).toMatchObject({
    process: "renderer",
    kind: "uncaught-error",
    error: { name: "Error" },
  });
});

test.describe(() => {
  // Skipped before the fixture launches the app.
  test.skip(
    process.platform === "linux",
    "Webforge ships for Windows and macOS; on Linux CI the forced renderer crash hangs and Electron never reports it",
  );

  test("a renderer crash leaves a local report", async ({ app }) => {
    await editorShown(app);

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer();
    });

    const { name, report } = await onlyReport();
    expect(name).toMatch(/^crash-\d{8}-\d{6}-renderer\.json$/);
    // The reason Electron gives: macOS reports a forced crash as the process being killed (#287).
    expect(report).toMatchObject({
      process: "renderer",
      kind: process.platform === "darwin" ? "killed" : "crashed",
    });

    // The crashed window has nothing to save or capture, so Webforge closes at once (#121), not
    // after waiting for a renderer that can't answer. Timed to when it says so: Electron's teardown
    // after that is the busy machine's (#1099).
    const started = Date.now();
    const closedAfter = app.saidClosed.then(() => Date.now() - started);
    await app.close();
    expect(await Promise.race([closedAfter, "never said so"])).toBeLessThan(
      shortLimit(5_000, "a renderer that can't answer is waited for as long as this"),
    );
  });
});

test("after a crash, the next start says so in the window once, after the tour's offer (#1733)", async ({
  app,
  relaunch,
}) => {
  await editorShown(app);

  // An uncaught error in main: Webforge keeps a report and closes (F-SITE-7).
  await app.evaluate(() => {
    setTimeout(() => {
      throw new Error("A crash for #1733");
    }, 0);
  });
  await onlyReport();
  // Webforge closes itself after the crash: waited for, not closed again.
  await app.untilClosed();

  // The next start offers the tour, as after the quick start (OB-1): the notice waits for it.
  const preferences = join(userData, "preferences.json");
  const kept = JSON.parse(readFileSync(preferences, "utf8")) as { onboarding: object };
  writeFileSync(
    preferences,
    JSON.stringify({ ...kept, onboarding: { ...kept.onboarding, tour: "offer" } }),
  );
  // Started again on the same user data and site, once the editor shows.
  const { page } = await relaunch();
  const notice = page.getByText(
    "Webforge closed unexpectedly. Check that your latest changes are in your site.",
  );
  const notNow = page.getByRole("button", { name: "Not Now" });
  await expect(notNow).toBeVisible();
  await expect(notice).toHaveCount(0);
  await notNow.click();
  // No box to close first: the window works, and the notice is in it, with the folder's button.
  await expect(notice).toBeVisible();
  await expect(page.getByRole("button", { name: "Open Crash Reports Folder" })).toBeVisible();

  // Told once: the next start says nothing, and main has nothing more to tell.
  const { page: again } = await relaunch();
  const told = await again.evaluate(() =>
    (window as unknown as RendererWindow).webforge.app.hasCrashNotice(),
  );
  expect(told).toBe(false);
  await expect(
    again.getByText(
      "Webforge closed unexpectedly. Check that your latest changes are in your site.",
    ),
  ).toHaveCount(0);
});
