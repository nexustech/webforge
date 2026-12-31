import { defineConfig } from "@playwright/test";
import { cpuSlowdown, OPEN_WAIT } from "./app/budget.js";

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
  // As many times longer when the app is slowed on purpose, as `timeForRun`'s waits are (#3037).
  // It's never under 1 anyway; written so that the check on short limits (#3099) can tell.
  timeout: 60_000 * Math.max(1, cpuSlowdown()),
  // A check waits as long as opening a site may take, not Playwright's 5 s (ADR 0014 §4, #3099):
  // one step stalls now and then on a runner that is otherwise as quick as ever.
  expect: { timeout: OPEN_WAIT },
  // On CI, a part stops after 10 failed tests (#3099): each may now take its whole minute, and a
  // badly broken pull request would run out of the part's time with most of its report unwritten.
  maxFailures: process.env.CI ? 10 : 0,
  // On CI, the whole run stops after 26 minutes (30 on macOS) with Playwright's report of the test
  // it was in and the ones it didn't reach: a run held up past the job's limit was cancelled with
  // no report at all (#1161). The E2E jobs allow 35 (40 on macOS, ci.yml), and the 9 minutes
  // between (10 on macOS) cover what the job does besides Playwright: its setup (about 1.5), `pnpm e2e`'s build
  // before the tests, uncached on a slow runner, and the report's upload after (2.3 minutes at the
  // median on macOS, 6.7 at most). CI runs the tests in parts (#1286): the app's in groups balanced
  // by each spec's time (#2133) and the exported site's in a job of their own, or in a full run two
  // on macOS (#3067) and one a browser on Windows (#3175). On the times of 22 Dec 2026, a group's
  // tests take about 16 minutes on Linux (3 groups), 13 on Windows (4,
  // #2724) and 13 on macOS (5). Some macOS runners run a whole group up to 1.9 times slower
  // (#2224), hence its fifth group and longer limit; SUITE_MINUTES in tools/src/e2e-groups.ts says the same, and
  // `pnpm e2e-durations --check` says how close each part comes to it.
  globalTimeout: process.env.CI ? (process.env.RUNNER_OS === "macOS" ? 30 : 26) * 60_000 : 0,
  // In CI, a run gone quiet is ended in minutes, saying where and what was still running (#2043).
  reporter: process.env.CI
    ? [
        ["list"],
        ["./stall-watch.reporter.ts"],
        ["./long-test.reporter.ts"],
        ["html", { open: "never" }],
        // What tools/src/e2e-chosen.ts reads: which tests ran, and how each went (#3037).
        ...(process.env.WEBFORGE_E2E_RESULTS
          ? [["json", { outputFile: process.env.WEBFORGE_E2E_RESULTS }] as const]
          : []),
      ]
    : "list",
  use: {
    trace: "retain-on-failure",
  },
  // The exported site's pages ask for reduced motion, and export/test.ts adds the no-motion sheet:
  // a test never reads a page mid-change (#1493). The app's windows get the same from
  // launchDesktopApp, as Playwright's options don't reach Electron's. A test about motion opts out.
  projects: [
    // Spec files only, as CI's groups take them (tools/src/e2e-groups.ts, #2133): with Playwright's
    // default, an `app/*.test.ts` would run here and never on CI.
    { name: "app", testDir: "./app", testMatch: /\.spec\.ts$/ },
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
