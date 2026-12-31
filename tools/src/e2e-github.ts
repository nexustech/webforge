// Runs named E2E test files on GitHub (#3037), in place of this shared computer: on another system,
// or over and over with the app slowed, to find or check a test that fails now and then. This
// starts ci.yml with `only=e2e` for the pushed branch, waits, and says which tests failed and how
// often. It never claims the computer, and changes nothing here.
//
// Usage (the "e2e:github" script in the root package.json):
//   pnpm e2e:github app/add.spec.ts export/links.spec.ts   once each, on Linux
//     --os linux|windows|macos    the system
//     --repeat 1|5|10|20          how many times each test runs
//     --slowed 1|2|3              how many times slower the app is (not the exported sites)
//   pnpm e2e:github --run <id>                             wait for one already started
//
// On Linux the exported sites open in Chromium, on macOS in Firefox and WebKit too, and on Windows
// in those and Edge. A run takes about 20 minutes of tests at most (`e2e-chosen.ts`).
//
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs as parseNodeArgs } from "node:util";
import {
  type ByHand,
  byHandOf,
  checkedNames,
  checkLength,
  choosable,
  readFailedLines,
} from "@webforge/tools/e2e-chosen";
import { readDurations, SYSTEMS, type System, systemOf } from "@webforge/tools/e2e-groups";
import {
  type BranchIo,
  changedFiles,
  currentBranch,
  failures,
  listed,
  pushedCommit,
  readRun,
  runNumber,
  Stopped,
  start,
  wait,
} from "@webforge/tools/lib/branch-run";
import { BUDGET, counted } from "@webforge/tools/lib/ci-runs";
import { ghAsync } from "@webforge/tools/lib/gh";
import { git } from "@webforge/tools/lib/git";
import { messageOf } from "@webforge/tools/lib/run";

/** The last job of a run of chosen tests, as ci.yml names it: no other run of ci.yml has it. */
export const LAST_JOB = "Chosen tests passed";

/** The job's name for a system, as ci.yml gives it, and its runner there. */
const JOB = /^Chosen E2E \(([\w-]+)\)$/;

/** How many browsers open the exported sites on each system. */
const BROWSERS: Readonly<Record<System, number>> = { linux: 1, windows: 4, macos: 3 };

/** What to start, or the run to pick up. */
export type Options =
  | { readonly run: string }
  | { readonly files: readonly string[]; readonly os: System; readonly byHand: ByHand };

/**
 * Reads the command line. `onDisk` are the test files there are, and `seconds` the times recorded
 * for them on each system: a wrong name, or too much at once, is said before anything starts.
 */
export function parseArgs(
  argv: readonly string[],
  onDisk: readonly string[],
  seconds: Readonly<Record<System, Readonly<Record<string, number>>>>,
): Options {
  const { values, positionals } = parseNodeArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      os: { type: "string" },
      repeat: { type: "string" },
      slowed: { type: "string" },
      run: { type: "string" },
    },
  });
  if (values.run !== undefined) {
    if (positionals.length > 0 || values.os || values.repeat || values.slowed) {
      throw new Stopped("--run picks up a run as it was started: give it nothing else.");
    }
    return { run: runNumber(values.run) };
  }
  const os = systemOf(values.os ?? "linux");
  if (os === undefined) throw new Stopped(`--os takes ${SYSTEMS.join(", ")}.`);
  const files = checkedNames(
    positionals.map((name) => name.replaceAll("\\", "/").replace(/^\.\//, "")),
    onDisk,
  );
  const byHand = byHandOf(Number(values.repeat ?? 1), Number(values.slowed ?? 1));
  checkLength(files, byHand, seconds[os], BROWSERS[os]);
  return { files, os, byHand };
}

const again = (id: string) => `pnpm e2e:github --run ${id}`;

/** Starts the run `options` ask for, unless something it needs isn't pushed. */
async function begin(io: BranchIo, options: Exclude<Options, { run: string }>): Promise<string> {
  const branch = currentBranch(io.git);
  const changed = changedFiles(io.git).map(({ path }) => path);
  if (changed.length > 0) {
    throw new Stopped(
      `These changes aren't committed, so GitHub wouldn't test them. Commit and push them first:\n${listed(changed)}`,
    );
  }
  pushedCommit(io.git, branch);
  const { files, os, byHand } = options;
  const id = await start(io, branch, {
    only: "e2e",
    specs: files.join(" "),
    os,
    repeat: String(byHand.repeat),
    slowed: String(byHand.slowed),
  });
  io.log(`Started run ${id}. If this is stopped: ${again(id)}`);
  return id;
}

/** Runs the files `options` name, or picks its run up, and says how it went; throws if it failed. */
export async function runOnGitHub(io: BranchIo, options: Options): Promise<void> {
  const id = "run" in options ? options.run : await begin(io, options);
  try {
    await finish(io, id);
  } catch (error) {
    if (error instanceof Stopped) throw error;
    throw new Stopped(`${messageOf(error)}\nRun ${id} isn't lost. To bring it back: ${again(id)}`);
  }
}

/** Waits for run `id` and says how it went. */
async function finish(io: BranchIo, id: string): Promise<void> {
  const { head_sha, html_url } = await readRun(io, id);
  io.log(`Testing ${head_sha.slice(0, 9)} on GitHub: ${html_url}`);
  const done = await wait(io, id, again(id));
  const { run, jobs } = done;
  if (run.conclusion === "cancelled") {
    throw new Stopped(
      `Run ${id} was cancelled, perhaps by a newer one of the branch on the same system.\n${html_url}`,
    );
  }
  if (!jobs.some((job) => job.name === LAST_JOB)) {
    throw new Stopped(`Run ${id} isn't one of chosen tests (only=e2e).`);
  }
  if (run.conclusion === "success") {
    io.log("Every chosen test passed, every time.");
    return;
  }
  const lines = await failures(io, done, LAST_JOB, readFailedLines);
  const runner = jobs
    .filter((job) => job.conclusion === "failure")
    .map((job) => JOB.exec(job.name)?.[1])
    .find((name) => name !== undefined);
  const report = `playwright-report-${runner}-chosen`;
  throw new Stopped(
    [
      ...lines,
      ...(runner === undefined
        ? []
        : [
            "",
            "Playwright's report, when its tests started, into a folder of its own; then open the part you want (first-app, first-export):",
            `  gh run download ${id} --name ${report} --dir <folder>`,
            "  pnpm --filter @webforge/e2e exec playwright show-report <folder>/first-app",
          ]),
    ].join("\n"),
  );
}

if (import.meta.main) {
  try {
    const root = resolve(import.meta.dirname, "../..");
    const options = parseArgs(
      process.argv.slice(2),
      choosable(resolve(root, "e2e")),
      readDurations().seconds,
    );
    const gh = counted(ghAsync, BUDGET.calls, "pick the run up with --run");
    await runOnGitHub(
      { git, gh, log: (line) => console.log(line), pause: sleep, now: Date.now },
      options,
    );
  } catch (error) {
    console.error(messageOf(error));
    process.exitCode = 1;
  }
}
