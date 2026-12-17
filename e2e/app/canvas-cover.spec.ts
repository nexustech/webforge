import { join } from "node:path";
import type { Page } from "@playwright/test";
import { APP_START_TIMEOUT_MS, CANVAS_START_TIMEOUT_MS, waitForCanvas } from "./launch.js";
import { answerInMain } from "./main-answers.js";
import { CANVAS_FRAME } from "./selectors.js";
import { stubFileDialogs } from "./sites.js";
import { stepsSince } from "./steps.js";
import { expect, test } from "./test.js";

// The canvas's cover (#1013): a site's markup is drawn before its compiled CSS arrives, and it
// looked broken for about 2 s on opening. From the moment the canvas has content, every frame
// shows either the site with its CSS or the cover over it.

// The folder the new site is saved in.
let dir: string;

// The fixture's app starts with no site, at Get started (test.ts).
test.use({ launch: { site: false } });

// Quarantined on Windows (#2605): once, on a Windows runner, every step that wrote to disk stalled
// (making the file 1.1 s against a median of 8 ms, storing the images 18 s, saving 7 s), so the
// site opened at 28.9 s and the cover never came within 30 s. At the file's level, so Windows
// doesn't launch the app for a test it won't run.
test.fixme(process.platform === "win32", "Creating the site can pass 30 s on Windows (#2605)");

test.beforeEach(({ folder }) => {
  // The fixture's folder (test.ts), removed once the app has closed (#2342).
  dir = folder;
});

/** What the editor window's watch saw, frame by frame, since it loaded. */
type Watch = { readonly sampled: number; readonly unstyled: number };

/**
 * Watches every frame of each page the editor's window loads: one with the canvas's site content
 * shown, neither styled nor covered, counts as unstyled.
 */
function watchCanvas(frameSelector: string) {
  if (window.top !== window) return;
  const watch = { sampled: 0, unstyled: 0 };
  Object.assign(window, { canvasWatch: watch });
  const sample = () => {
    const frame = document.querySelector<HTMLIFrameElement>(frameSelector);
    const body = frame?.contentDocument?.body;
    if (body !== undefined && body !== null && (body.textContent ?? "").trim() !== "") {
      watch.sampled += 1;
      const styled = frame?.contentDocument?.querySelector("style[data-webforge-site-css]");
      const covered = document.querySelector(".editor__canvas-cover") !== null;
      if ((styled === null || styled === undefined) && !covered) watch.unstyled += 1;
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

const watched = (page: Page) =>
  page.evaluate(() => (window as unknown as { canvasWatch: Watch }).canvasWatch);

test("never shows a site's page unstyled, as it's created or opened again", async ({
  app,
  page,
}) => {
  // On a Windows runner, making the Café site once took over 30 s, so the editor never opened
  // (#1871): its images were a commit each, which stalled together (#1852). They're one commit now.
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(app, join(dir, "Rosa's Bakery.wforge"));
  // For the window as it starts over with the new site, and each time it loads again.
  await app.context().addInitScript(watchCanvas, CANVAS_FRAME);
  // As a cold, busy machine's first compile is held (#1013: 2 s and more), so the page's markup is
  // drawn well before its styles come.
  await answerInMain(app, "canvas:compile-css", { holdMs: 2_000 });

  // The Café template: a photo at full size, and a menu as a bulleted list, unstyled.
  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });
  await quickStart.getByRole("radio", { name: "Food and drink" }).click();
  await quickStart.getByRole("textbox", { name: "Business or site name" }).fill("Rosa's Bakery");
  const pressed = Date.now();
  await quickStart.getByRole("button", { name: "Create site" }).click();
  /** A failure, with each step main timed since Create: where a stall was (#1871). */
  const withSteps = async (error: unknown): Promise<never> => {
    const said = error instanceof Error ? error.message : String(error);
    const steps = await stepsSince(app, pressed);
    throw new Error(`${said}\n${steps}`);
  };

  // Held over a second (LOADING_DELAY_MS, #1745), the cover says why the canvas is empty (#1167). The site can take longer than
  // Playwright's 5 s to open on a busy runner (Windows CI, PR 1331): the CSS is held 2 s from then,
  // so the cover still comes.
  await expect(page.locator(".editor__canvas-cover"))
    .toHaveText("Opening your site…", { timeout: CANVAS_START_TIMEOUT_MS })
    .catch(withSteps);
  await waitForCanvas(page).catch(withSteps);
  await expect(page.locator(".editor__canvas-cover")).toHaveCount(0);
  const created = await watched(page);
  expect(created.sampled).toBeGreaterThan(0);
  expect(created.unstyled).toBe(0);

  // Opened again: the window loads the site afresh.
  await page.reload();
  await waitForCanvas(page);
  await expect(page.locator(".editor__canvas-cover")).toHaveCount(0);
  const reopened = await watched(page);
  expect(reopened.sampled).toBeGreaterThan(0);
  expect(reopened.unstyled).toBe(0);
});
