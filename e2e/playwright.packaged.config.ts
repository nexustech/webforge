import { defineConfig } from "@playwright/test";
import { OPEN_WAIT } from "./app/budget.js";

// Tests of the packaged app (electron-builder --dir output). `pnpm e2e:packaged` at the repository
// root packages the app first.
export default defineConfig({
  testDir: "./packaged",
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  // As the app's own tests (#3099).
  expect: { timeout: OPEN_WAIT },
  // In CI, a run gone quiet is ended in minutes, saying where and what was still running (#2043).
  reporter: process.env.CI
    ? [
        ["list"],
        ["./stall-watch.reporter.ts"],
        ["./long-test.reporter.ts"],
        ["html", { open: "never" }],
      ]
    : "list",
});
