import { defineConfig } from "@playwright/test";

// Tests of the packaged app (electron-builder --dir output). `pnpm e2e:packaged` at the repository
// root packages the app first.
export default defineConfig({
  testDir: "./packaged",
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  // In CI, a run gone quiet is ended in minutes, saying where and what was still running (#2043).
  reporter: process.env.CI
    ? [["list"], ["./stall-watch.reporter.ts"], ["html", { open: "never" }]]
    : "list",
});
