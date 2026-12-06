import { defineConfig } from "@playwright/test";

/**
 * Retries for Chromium and Edge's exported-site tests: one, which export/test.ts lets run only
 * after the site's server refused a request with net::ERR_NO_BUFFER_SPACE (#1892).
 */
const BUFFER_SPACE_RETRIES = 1;

// E2E tests against the production build in apps/desktop/out, so build the app first:
// `pnpm e2e` at the repository root does both.
//
// - app: the Electron app itself.
// - export-setup → export-*: the app exports the fixture site once, and the pipeline every
//   template (3.10), then Chromium, Firefox and WebKit, and Edge on Windows, open them from disk
//   (file://) with the network blocked (X1, C8).
export default defineConfig({
  // One Electron instance at a time keeps runs stable on CI machines.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  // On CI, the whole run stops after 26 minutes with Playwright's report of the test it was in and
  // the ones it didn't reach: a run held up past the job's limit was cancelled with no report at
  // all (#1161). The E2E jobs allow 35 (ci.yml), and the 9 minutes between cover what the job does
  // besides Playwright: its setup (about 1.5), `pnpm e2e`'s build before the tests, uncached on a
  // slow runner, and the report's upload after. CI runs the tests in parts (#1286): the app's in
  // shards and the exported site's in a job of their own. Over 40 runs to 1 Dec 2026 (#1808), the
  // slowest shard's tests took at most 16.5 minutes on Windows (3 shards) and Linux (2), but 22.8 to
  // 26.5 on macOS's three, so macOS now has four, about 14 minutes each at the median.
  globalTimeout: process.env.CI ? 26 * 60_000 : 0,
  // In CI, a run gone quiet is ended in minutes, saying where and what was still running (#2043).
  reporter: process.env.CI
    ? [["list"], ["./stall-watch.reporter.ts"], ["html", { open: "never" }]]
    : "list",
  use: {
    trace: "retain-on-failure",
  },
  // The exported site's pages ask for reduced motion, and export/test.ts adds the no-motion sheet:
  // a test never reads a page mid-change (#1493). The app's windows get the same from
  // launchDesktopApp, as Playwright's options don't reach Electron's. A test about motion opts out.
  projects: [
    { name: "app", testDir: "./app" },
    { name: "export-setup", testDir: "./export", testMatch: /\.setup\.ts$/ },
    ...(["chromium", "firefox", "webkit"] as const).map((browserName) => ({
      name: `export-${browserName}`,
      testDir: "./export",
      testMatch: /\.spec\.ts$/,
      dependencies: ["export-setup"],
      // One retry where the browser can name net::ERR_NO_BUFFER_SPACE, which export/test.ts
      // allows for that error alone (#1892; product owner, 6 Dec 2026).
      retries: browserName === "chromium" ? BUFFER_SPACE_RETRIES : 0,
      use: { browserName, reducedMotion: "reduce" as const },
    })),
    // Edge, installed with Windows, which has no other browser to try the exported site in (3.10).
    ...(process.platform === "win32"
      ? [
          {
            name: "export-msedge",
            testDir: "./export",
            testMatch: /\.spec\.ts$/,
            dependencies: ["export-setup"],
            retries: BUFFER_SPACE_RETRIES,
            use: {
              browserName: "chromium" as const,
              channel: "msedge",
              reducedMotion: "reduce" as const,
              // A launch that hangs fails within 45 s, before the test's own 60 s, saying so, rather
              // than running out the job's 26 minutes in silence, as once on a fresh runner (#2017).
              launchOptions: { timeout: 45_000 },
            },
          },
        ]
      : []),
  ],
});
