import { defineConfig } from "@playwright/test";
import { OPEN_WAIT } from "./app/budget.js";

// The app's timings against architecture §10 (ADR 0007, 5.1) against a `--mode perf` build of the
// app: `pnpm e2e:perf` from the repository root, and CI's Performance job on Windows and macOS:
// nightly, from Run workflow and on the release pull request, which a miss can fail. Never part of
// `pnpm e2e` or any other pull request's CI, so timing noise can't fail unrelated builds. On CI a
// miss must repeat to fail: one retry, as a shared runner's one slow moment isn't the app's. On
// macOS a figure never fails, as its runner's speed varies twofold (#2386): it's reported only
// (`holdToBudget`, `app/budget.ts`). A failure keeps its trace and screenshot,
// which the job uploads.
export default defineConfig({
  testDir: "./perf",
  testMatch: /\.perf\.ts$/,
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  // Every wait for what the app shows is far past any budget (ADR 0014), so a slow run, as macOS'
  // runner's often is (#2386), fails on its figures where they gate, never on a wait.
  expect: { timeout: OPEN_WAIT },
  reporter: "list",
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
});
