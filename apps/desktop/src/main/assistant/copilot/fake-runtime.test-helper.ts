import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import {
  NOTES_FILE,
  type RuntimeNote,
  type RuntimePlan,
  writePlan,
} from "./fake-runtime-process.test-helper.js";

/**
 * A stand-in for Copilot's runtime (6.37c), for the service's tests: a real child process the real
 * SDK starts and speaks to, which does what `plan` says. `dir` is where its files go: a folder of
 * the test's, not the app's data.
 */
export function fakeRuntime(dir: string, plan: RuntimePlan = {}) {
  mkdirSync(dir, { recursive: true });
  writePlan(dir, plan);
  // The SDK runs a `.js` file with the Node it's in, which runs the TypeScript one itself.
  const program = join(dir, "copilot-runtime.js");
  const source = new URL("./fake-runtime-process.test-helper.ts", import.meta.url).href;
  writeFileSync(
    program,
    `import(${JSON.stringify(source)}).then((fake) => fake.runFakeRuntime(${JSON.stringify(dir)}));`,
  );
  const notes = (): RuntimeNote[] =>
    existsSync(join(dir, NOTES_FILE))
      ? readFileSync(join(dir, NOTES_FILE), "utf8")
          .trimEnd()
          .split("\n")
          .map((line) => JSON.parse(line))
      : [];
  /** Each time it was started, oldest first. */
  const starts = () => notes().flatMap((note) => ("pid" in note ? [note] : []));
  const running = () => starts().filter(({ pid }) => isRunning(pid));
  return {
    path: () => program,
    /** Has it do otherwise from its next request. */
    plan: (next: RuntimePlan) => writePlan(dir, next),
    starts,
    /** Those of them still running. */
    running,
    /** What it was asked with `method`. */
    asked: (method: string) =>
      notes().flatMap((note) => ("method" in note && note.method === method ? [note.params] : [])),
    /** Ends the running one as a crash does. */
    crash: async () => {
      for (const { pid } of running()) process.kill(pid, "SIGKILL");
      await expect.poll(running).toEqual([]);
    },
  };
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
