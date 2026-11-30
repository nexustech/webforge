import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { BACKGROUND_WAIT, timeForRun } from "./budget.js";
import {
  APP_START_TIMEOUT_MS,
  launchDesktopApp,
  removeWhenFree,
  type WebforgeApp,
  waitForCanvas,
} from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { stubFileDialogs } from "./sites.js";
import { createFromTemplate, TEMPLATES } from "./templates.js";

// Media's thumbnails come when they're wanted (#1682): on a new Café site, Settings › General's
// Logo picker showed its eight pictures over a second after it opened (PR 1681's screenshots).
// They're made in the background once the canvas has drawn the site, so a person opening Settings
// a moment later finds them made. Each test prints how long they took, for CI's runs to compare.

/**
 * How long after the page shows a person opens Settings, at the soonest: the background starts 2 s
 * after (`AFTER_DRAWN_MS`), leaving the opening's last work to go first.
 */
const A_MOMENT_MS = 5_000;

/** The issue's limit: the Logo picker's last thumbnail drawn within this of Settings opening. */
const THUMBNAILS_SHOWN_MS = 300;

let dir: string;
let app: WebforgeApp | undefined;

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "webforge-thumbnails-"));
});

test.afterEach(async () => {
  await app?.close();
  app = undefined;
  void removeWhenFree(dir);
});

/** A new site from the Café template, its page drawn on the canvas. */
async function newCafe(): Promise<{ readonly app: WebforgeApp; readonly page: Page }> {
  const launched = await launchDesktopApp({ userDataDir: join(dir, "user-data"), site: false });
  app = launched;
  const page = await launched.firstWindow();
  await expect(page.getByRole("heading", { name: "Get started" })).toBeVisible({
    timeout: APP_START_TIMEOUT_MS,
  });
  await stubFileDialogs(launched, join(dir, "Café.wforge"));
  await createFromTemplate(page, TEMPLATES[0]);
  await waitForCanvas(page);
  return { app: launched, page };
}

/**
 * Starts timing in the page, then does `open`; resolves with how long it took from then until at
 * least `count` thumbnails in the first element matching `root` had all loaded.
 */
async function timeThumbnails(
  page: Page,
  root: string,
  count: number,
  open: () => Promise<void>,
): Promise<number> {
  const timing = page.evaluate(
    ({ root, count, limit }) =>
      new Promise<number>((resolve, reject) => {
        const started = performance.now();
        const timer = setTimeout(
          () => reject(new Error(`No ${count} thumbnails in ${root}`)),
          limit,
        );
        const check = () => {
          const images = [
            ...(document
              .querySelector(root)
              ?.querySelectorAll<HTMLImageElement>('img[src^="webforge-media://thumbnail/"]') ??
              []),
          ];
          if (
            images.length >= count &&
            images.every((image) => image.complete && image.naturalWidth > 0)
          ) {
            clearTimeout(timer);
            resolve(performance.now() - started);
            return;
          }
          requestAnimationFrame(check);
        };
        check();
      }),
    { root, count, limit: BACKGROUND_WAIT },
  );
  await open();
  return Math.round(await timing);
}

const report = (what: string, ms: number) => {
  test.info().annotations.push({ type: "thumbnails", description: `${what}: ${ms} ms` });
  console.log(`[thumbnails] ${what}: ${ms} ms`);
};

test("shows Settings' Logo picker's thumbnails at once, opened a moment after a new site", async () => {
  // Quarantined on Windows: 301 ms against its 300 ms on CI once (run 46325248974), and 247 ms on
  // the re-run (46328702627). Fixed or deleted within a week, under the flaky-test rule.
  test.fixme(process.platform === "win32", "flaky on Windows CI: #1728");
  const { app, page } = await newCafe();
  // As a person would: not in the same instant the page shows. A pause, which is what's measured,
  // not a wait for something to happen.
  // biome-ignore lint/suspicious/noPlaywrightWaitForTimeout: a person's pause, the case measured.
  await page.waitForTimeout(A_MOMENT_MS);

  const ms = await timeThumbnails(page, '[role="dialog"]', 8, () =>
    chooseFromMenu(app, page, "Site", "Site Settings…"),
  );

  report("Settings › General, a moment after the page shows", ms);
  expect(ms).toBeLessThanOrEqual(timeForRun(THUMBNAILS_SHOWN_MS));
});

test("shows Settings' thumbnails opened the instant the page shows", async () => {
  const { app, page } = await newCafe();

  const ms = await timeThumbnails(page, '[role="dialog"]', 8, () =>
    chooseFromMenu(app, page, "Site", "Site Settings…"),
  );
  report("Settings › General, the instant the page shows", ms);
});

test("shows Media's thumbnails opened the instant the page shows", async () => {
  const { page } = await newCafe();

  const media = await timeThumbnails(page, 'section[aria-label="Media"]', 8, () =>
    page
      .getByRole("region", { name: "Right panels" })
      .getByRole("tab", { name: "Media", exact: true })
      .click(),
  );
  report("Media, the instant the page shows", media);
});
