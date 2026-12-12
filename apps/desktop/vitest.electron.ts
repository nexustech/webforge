import { createRequire } from "node:module";
import { readyElectron } from "@webforge/test-utils/electron";

// Electron's binary unpacked once, in Vitest's own process, before any of this project's test
// workers start (#2390): two of them loading Electron at once both unpacked it, and one failed.
// Not tools/src/ensure-electron.ts, which also renames macOS's bundle, as `pnpm dev` needs and a
// test run mustn't. Vitest runs it for every run with a test of this project, whatever started
// the run (`pnpm test`, `check:quick`, the compiled config, which extends this one), with no time
// limit, so a first download fits. It orders one Vitest process's workers only: two processes
// started together on a fresh install (an editor's test runner beside check:quick) can still race,
// rare enough to need no lock.
export function setup(): void {
  readyElectron(createRequire(import.meta.url));
}
