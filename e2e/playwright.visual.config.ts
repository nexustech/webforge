import { defineConfig } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import { SCREENSHOT_TOLERANCE } from "./visual/tolerance.js";

// The editor UI's and the site components' stories (packages/editor-ui, packages/site-components):
// axe on every story in each theme (and, for site components, on Desktop and Mobile, and those
// tagged `wide` at 1920 × 1080), and screenshots in the pinned Linux CI container (R8), where fonts
// and rendering are stable. Build both Storybooks first: `pnpm visual` at the repository root does
// all of it. Screenshots are compared only when VISUAL_SCREENSHOTS=1, so local runs on Windows or
// macOS check accessibility only. Keep the ports in step with visual/stories.spec.ts.
//
// The templates' thumbnails (2.14b) are a project of their own: each template's home page, built by
// the pipeline, screenshotted beside the template (`packages/templates/templates/<id>/`), in the
// same container, so CI checks them as it does the stories. `pnpm template-thumbnails` rewrites
// them. Every page of every template is another (2.16): axe and screenshots on Desktop, Mobile
// and at 1920 × 1080 (#2638).
const EDITOR_PORT = 6107;
const SITE_PORT = 6108;

export default defineConfig({
  testDir: "./visual",
  // Every story is its own test in one file; run them across workers.
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // The slowest stories and thumbnails take 4–5 s on CI's runners, but up to 18 s run alone in a
  // local `pnpm visual:docker`, and over 30 s in a full one, with six workers. At 30 s, whichever
  // was unluckiest timed out (#754). A minute still fails a story that hangs.
  timeout: 60_000,
  reporter: process.env.CI
    ? [["list"], ["./long-test.reporter.ts"], ["html", { open: "never" }]]
    : "list",
  snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}",
  expect: {
    // Likewise, a tall page's full-page screenshot, taken until two in a row match, took over the
    // default 5 s under a full local run's load (Themes › Atelier, #754).
    // Under the app's 30 s: a story opens no window and saves nothing.
    timeout: shortLimit(15_000, "a story has a minute in all, for its checks in both themes"),
    toHaveScreenshot: { animations: "disabled", caret: "hide", ...SCREENSHOT_TOLERANCE },
  },
  use: {
    browserName: "chromium",
    viewport: { width: 800, height: 480 },
    // Menus and dialogs fade in; axe must not measure contrast halfway through a fade.
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    // A workaround for a fault in Chromium (#2897): without it, about 1 draw in 1,000 of the Theme
    // panel's stories never finished, or never gave its screenshot. It turns off the background job
    // that draws a page's far-off tiles. On Linux that job can be told to give way, and it seems to
    // leave without waking the job that shows the frame, so the page waits for ever (that last step
    // is inferred). It holds back all of the browser's lowest-priority work. See whether it's still
    // needed when Playwright moves to a newer Chromium than 156. `background-drawing.spec.ts` checks
    // that it works, as Chromium says nothing of a switch it doesn't know.
    launchOptions: { args: ["--disable-best-effort-tasks"] },
  },
  projects: [
    // The stories, and the checks that the screenshot tolerance sees a missing panel (#281), that
    // the browser draws nothing in the background (#2897) and that axe sees inside a frame (#3084).
    { name: "stories", testMatch: /(?:stories|tolerance|background-drawing|axe)\.spec\.ts$/ },
    {
      name: "template-thumbnails",
      testMatch: /template-thumbnails\.spec\.ts$/,
      snapshotPathTemplate: "../packages/templates/templates/{arg}{ext}",
      // A desktop page's first screen; cards show it scaled down.
      use: { viewport: { width: 1280, height: 800 } },
    },
    // Every page of every template, on Desktop, Mobile and at 1920 × 1080 (2.16, #2638): axe, and
    // screenshots beside the stories'.
    { name: "template-pages", testMatch: /template-pages\.spec\.ts$/, timeout: 120_000 },
  ],
  webServer: [
    {
      command: `node visual/serve-storybook.ts editor-ui ${EDITOR_PORT}`,
      url: `http://127.0.0.1:${EDITOR_PORT}/index.json`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `node visual/serve-storybook.ts site-components ${SITE_PORT}`,
      url: `http://127.0.0.1:${SITE_PORT}/index.json`,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
