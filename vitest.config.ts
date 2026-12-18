import { readdirSync } from "node:fs";
import { defineConfig } from "vitest/config";
import { WORKERS } from "./vitest.load.js";

type Thresholds = { lines: number; branches: number; functions: number; statements: number };

/** Core logic is held to a higher bar (engineering standards §5). */
const CORE_PACKAGES = new Set([
  "model",
  "history",
  "storage",
  "pipeline",
  "publish",
  "commands",
  "site-check",
  "help",
]);
const CORE: Thresholds = { lines: 90, branches: 85, functions: 90, statements: 90 };
const DEFAULT: Thresholds = { lines: 80, branches: 80, functions: 80, statements: 80 };

const workspaces = [
  ...["apps", "packages"].flatMap((group) =>
    readdirSync(group, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({ path: `${group}/${entry.name}`, name: entry.name })),
  ),
  { path: "tools", name: "tools" },
];

/**
 * One shard of a sharded run (CI's unit-test jobs, #1347): it holds only its own part of the
 * coverage, so it checks no thresholds. `vitest --merge-reports --coverage` merges the shards'
 * coverage and checks them there, on the whole.
 */
const shard = process.argv.some((arg) => arg.startsWith("--shard"));

export default defineConfig({
  test: {
    projects: workspaces.map((ws) => ws.path),
    // Half the CPU threads, not all but one. The DOM-heavy desktop tests are CPU-bound, and with a
    // worker on almost every thread they timed out whenever anything else ran beside them (another
    // session's checks or E2E). Three runs at once: 5 timeouts before, none after, at the same
    // wall time; and a run on its own is no slower.
    maxWorkers: WORKERS,
    // After-hooks in reverse order of registration: a test file's `tempDirFactory()`, made first,
    // removes its folders after the file's own `afterEach` has closed what's in them (#1977).
    // Vitest's default today, pinned so a change of default can't leave a store open on Windows.
    sequence: { hooks: "stack" },
    coverage: {
      provider: "v8",
      include: workspaces.map((ws) => `${ws.path}/src/**/*.{ts,tsx}`),
      exclude: [
        "**/*.test.{ts,tsx}",
        // Storybook stories are checked by e2e/visual (axe and screenshots), not unit coverage.
        "**/*.stories.tsx",
        // Fakes and helpers that only tests import (e.g. fake-engine, fake-netlify).
        "**/*.test-helper.{ts,tsx}",
        "**/*.d.ts",
        // Process entry points only wire tested modules together; Playwright E2E tests cover them.
        "apps/desktop/src/main/index.ts",
        // The bridge's entry point reads its settings and runs it; bridge.test.ts runs it bundled.
        "packages/mcp-bridge/src/main.ts",
        // Native message boxes and file dialogs only; recovery.ts holds the tested flow.
        "apps/desktop/src/main/recovery-dialogs.ts",
        // Electron wiring of the crash reports; crash-reports.ts and crash-handlers.ts are tested.
        "apps/desktop/src/main/diagnostics/crash-wiring.ts",
        "apps/desktop/src/preload/index.ts",
        "apps/desktop/src/preload/help.ts",
        "apps/desktop/src/renderer/main.tsx",
        "apps/desktop/src/renderer/help/main.tsx",
        "apps/desktop/src/worker/export-worker.ts",
        // Exists only in the electron-vite bundle (?base64 imports); the app E2E export covers it.
        "apps/desktop/src/worker/bundled-resources.ts",
      ],
      reporter: ["text-summary", "html", "lcov"],
      // One threshold set per workspace, so every package meets its floor on its own.
      thresholds: shard
        ? {}
        : Object.fromEntries(
            workspaces.map((ws) => [
              `${ws.path}/src/**`,
              CORE_PACKAGES.has(ws.name) ? CORE : DEFAULT,
            ]),
          ),
    },
  },
});
