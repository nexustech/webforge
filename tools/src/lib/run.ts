import { spawnSync } from "node:child_process";
import { z } from "zod";

// Running a script and what it runs (#1985): how a command line says what went wrong, and the
// Biome run that formats what a generator wrote. Imported as `@webforge/tools/lib/run`.

/** What a command line prints for `error`: zod's issues readably, else the error's message. */
export function messageOf(error: unknown): string {
  return error instanceof z.ZodError
    ? z.prettifyError(error)
    : error instanceof Error
      ? error.message
      : String(error);
}

/**
 * Formats `files` in the repository at `root` as the repository formats its files (`biome check
 * --write`: imports sorted, long lines wrapped), printing nothing; false if it couldn't.
 */
export function formatWritten(files: readonly string[], root: string): boolean {
  const biome = spawnSync("pnpm", ["exec", "biome", "check", "--write", ...files], {
    cwd: root,
    stdio: "ignore",
    shell: true,
  });
  return biome.status === 0;
}

/** Runs `pnpm <args>` in the repository at `root`, printing nothing; false if it failed. */
export function runPnpm(args: readonly string[], root: string): boolean {
  return spawnSync("pnpm", args, { cwd: root, stdio: "ignore", shell: true }).status === 0;
}

/** Waits `ms` on this thread, for a command line with nothing else to do meanwhile. */
export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
