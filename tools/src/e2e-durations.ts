// Each app E2E spec's time on each system, from CI's logs, for the groups CI runs them in
// (`tools/src/e2e-groups.ts`, #2133). It writes `e2e/app-durations.json`.
//
// It looks through ci.yml's latest completed runs of pull requests and of main's nightly checks,
// newest first, for runs whose `app-N` parts on a system all passed and ran tests, until it has
// {@link RUNS} on each system. It reads those parts' logs, where Playwright's `list` reporter
// gives each test's time ("ok 8 [app] › app/preview.spec.ts:63:1 › … (4.6s)"; `✓` on Linux),
// sums each spec's tests in each run, and keeps each spec's median over the runs. CI uploads no
// JSON report, so the lines are read as they are, and a result line it can't read stops it,
// naming the job and the line, as does a log whose results don't add up to Playwright's "N passed"
// line: a change of format can't quietly give wrong groups.
//
// Run it again after adding, removing or splitting a spec, and when a look back finds the parts
// of a run far apart (docs/commands.md); then commit the file. A new spec counts as the median
// until then.
//
// Usage (the root "e2e-durations" script):
//   pnpm e2e-durations [--runs <n>] [--max-calls <n>]
//   --runs <n>       each system's runs to take the median over, 10 by default
//   --max-calls <n>  the most GitHub API calls it may make, 400 by default
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
// The logs hold test names and timings only; it keeps spec paths and seconds.
//
// What it costs: the run list (one call a hundred runs), one call for each run's jobs, eight at a
// time until it has enough runs, and one for each part's log (10 runs of 10 parts is 100): about
// 110 calls when most recent runs passed (107 on 7 Dec), and up to about 200 when it must look
// through many runs with a failed part. It counts each against --max-calls (400), as
// `lib/ci-runs.ts` says.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  DURATIONS_FILE,
  type Durations,
  durationsSchema,
  readDurations,
  SYSTEMS,
  type System,
} from "@webforge/tools/e2e-groups";
import {
  BudgetSpent,
  checkReserve,
  counted,
  type Job,
  jobsOf,
  listRuns,
  pooled,
  type Run,
  readLog,
  wouldPass,
} from "@webforge/tools/lib/ci-runs";
import { type GhAsync, ghAsync } from "@webforge/tools/lib/gh";
import { formatWritten, messageOf } from "@webforge/tools/lib/run";
import { spread } from "@webforge/tools/lib/stats";
import { z } from "zod";

/** Each system's runs to take the median over, by default. */
export const RUNS = 10;

/** The most recent runs of ci.yml it looks through. */
export const RUNS_LOOKED_AT = 100;

/** The GitHub API calls it may make, by default. */
export const MAX_CALLS = 400;

/** What to do when the budget would be passed. */
const ADVICE = "give fewer --runs, or more --max-calls";

/** Each system's runner, as CI's job names give it. */
const RUNNERS: Readonly<Record<string, System>> = {
  "ubuntu-latest": "linux",
  "windows-latest": "windows",
  "macos-latest": "macos",
};

/** An app part's job, by its name: "E2E (ubuntu-latest, app-2)". */
export function appPart(
  name: string,
): { readonly system: System; readonly part: number } | undefined {
  const match = /^E2E \(([\w-]+), app-(\d+)\)$/.exec(name);
  const system = RUNNERS[match?.[1] ?? ""];
  return system === undefined ? undefined : { system, part: Number(match?.[2]) };
}

/**
 * Each system's app parts in a run's `jobs`, when all of them passed: parts 1 to n, each once.
 * A system with no parts, or any part that didn't pass, is left out.
 */
export function passedParts(jobs: readonly Job[]): Map<System, Job[]> {
  const bySystem = new Map<System, { job: Job; part: number }[]>();
  for (const job of jobs) {
    const found = appPart(job.name);
    if (found === undefined) continue;
    bySystem.set(found.system, [...(bySystem.get(found.system) ?? []), { job, part: found.part }]);
  }
  const passed = new Map<System, Job[]>();
  for (const [system, parts] of bySystem) {
    const numbers = parts.map((each) => each.part).toSorted((a, b) => a - b);
    const whole = numbers.every((part, at) => part === at + 1);
    if (whole && parts.every((each) => each.job.conclusion === "success")) {
      passed.set(
        system,
        parts.map((each) => each.job),
      );
    }
  }
  return passed;
}

/** A log line without its colours, the job's and step's names, or GitHub's time stamp. */
const ESCAPES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
function textOf(line: string): string {
  const plain = line.replace(ESCAPES, "").replace(/\r$/, "");
  return plain
    .slice(plain.lastIndexOf("\t") + 1)
    .replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/, "");
}

/** A result line of the `list` reporter: its mark, project, file and the rest. */
const RESULT = /^\s*(\S+)\s+\d+\s+\[([^\]]+)\] › (.+?):\d+:\d+ › (.*)$/;

/** A test's time, as Playwright prints it at the end of its line. */
const TIME = /\((\d+(?:\.\d+)?)(ms|s|m|h)\)$/;

const SECONDS_PER = { ms: 0.001, s: 1, m: 60, h: 3600 } as const;

/** The marks of a test that ran, and of one skipped. */
const RAN = new Set(["ok", "✓", "✘", "x"]);
const SKIPPED = "-";

/**
 * Each app spec's seconds in one job's `log`, its tests' times summed, by its path
 * (`app/add.spec.ts`), or `undefined` when the job ran no tests at all (no result and no summary:
 * once, a trial branch's part passed in seconds having run none). Throws, naming `job`, on a result
 * line it can't read, and when the tests that ran don't add up to Playwright's summary.
 */
export function specSeconds(log: string, job: string): Map<string, number> | undefined {
  const seconds = new Map<string, number>();
  let ran = 0;
  let summary: number | undefined;
  for (const line of log.split("\n")) {
    const text = textOf(line);
    const counts = /^\s*(\d+) (passed|failed|flaky)\b/.exec(text);
    if (counts !== null) {
      summary = (summary ?? 0) + Number(counts[1]);
      continue;
    }
    const result = RESULT.exec(text);
    if (result === null) continue;
    const [, mark = "", project, file = "", rest = ""] = result;
    const spec = file.replaceAll("\\", "/");
    // A skipped test takes no time, but its spec is measured: one skipped on a system is 0 there.
    if (mark === SKIPPED) {
      if (project === "app") seconds.set(spec, seconds.get(spec) ?? 0);
      continue;
    }
    const time = TIME.exec(rest);
    if (!RAN.has(mark) || time === null) {
      throw new Error(`Can't read this result line in ${job}'s log: ${text.trim()}`);
    }
    ran++;
    if (project !== "app") continue;
    const unit = time[2] as keyof typeof SECONDS_PER;
    seconds.set(spec, (seconds.get(spec) ?? 0) + Number(time[1]) * SECONDS_PER[unit]);
  }
  if (summary === undefined && ran === 0) return undefined;
  if (summary === undefined) {
    throw new Error(`${job}'s log has no "N passed" line: was it cut short?`);
  }
  if (summary !== ran) {
    throw new Error(
      `${job}'s log reads ${ran} test results, but Playwright counted ${summary}: a line in a format this doesn't know?`,
    );
  }
  return seconds;
}

/** One spec's seconds in a run, each run's specs summed over its parts. */
export type RunSeconds = ReadonlyMap<string, number>;

/** Each spec's median over `runs`, rounded to a tenth, sorted by spec. */
export function medians(runs: readonly RunSeconds[]): Record<string, number> {
  const all = new Map<string, number[]>();
  for (const run of runs) {
    for (const [spec, time] of run) all.set(spec, [...(all.get(spec) ?? []), time]);
  }
  return Object.fromEntries(
    [...all.keys()]
      .toSorted()
      .map((spec) => [spec, Math.round(spread(all.get(spec) ?? []).median * 10) / 10]),
  );
}

/** What {@link main} runs with: the real `gh`, pauses and files unless a test gives others. */
export type MainOptions = {
  readonly gh?: GhAsync;
  readonly pause?: (ms: number) => Promise<unknown>;
  readonly print?: (line: string) => void;
  readonly write?: (durations: Durations) => void;
  /** The durations as they are, which a system with no run this time keeps. */
  readonly existing?: () => Durations | undefined;
};

/** The repository's root. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The durations file as it is, or nothing when there's none or it doesn't read. */
function readExisting(): Durations | undefined {
  try {
    return readDurations(ROOT);
  } catch {
    return undefined;
  }
}

/** Writes the durations file, formatted as the repository formats it. */
function writeDurations(durations: Durations): void {
  writeFileSync(join(ROOT, DURATIONS_FILE), `${JSON.stringify(durations, null, 2)}\n`);
  formatWritten([DURATIONS_FILE], ROOT);
}

/** Measures and writes the durations for the arguments `argv`. */
export async function main(argv: readonly string[], options: MainOptions = {}): Promise<void> {
  const print = options.print ?? console.log;
  const { values } = parseArgs({
    args: [...argv],
    options: { runs: { type: "string" }, "max-calls": { type: "string" } },
  });
  const count = (option: string) =>
    z.coerce
      .number({ error: `${option} is a number` })
      .int()
      .positive();
  const wanted = count("--runs").parse(values.runs ?? RUNS);
  const budget = count("--max-calls").parse(values["max-calls"] ?? MAX_CALLS);
  const gh = options.gh ?? ghAsync;
  await checkReserve(gh, budget);
  const spent = counted(gh, budget, ADVICE, options.pause);

  // The runs whose parts all passed, newest first, until each system has enough.
  // Pull requests' runs and the nightly runs of main: a run started by hand may be of any branch.
  const listed = (await listRuns(spent, { limit: RUNS_LOOKED_AT })).filter(
    (run) =>
      (run.conclusion === "success" || run.conclusion === "failure") &&
      (run.event === "pull_request" || run.event === "schedule"),
  );
  const taken = new Map<System, { run: Run; jobs: Job[] }[]>(SYSTEMS.map((each) => [each, []]));
  const enough = () => SYSTEMS.every((system) => (taken.get(system)?.length ?? 0) >= wanted);
  for (let at = 0; at < listed.length && !enough(); at += 8) {
    const batch = listed.slice(at, at + 8);
    wouldPass(spent, batch.length, budget, "Listing the next runs' jobs", ADVICE);
    // A run whose jobs GitHub won't list (a 502 after the retries) is passed over, and said.
    const jobs = await pooled(batch, 8, (run) =>
      jobsOf(spent, String(run.databaseId)).catch((error: unknown) => {
        if (error instanceof BudgetSpent) throw error;
        print(`Run ${run.databaseId}'s jobs couldn't be listed: it isn't counted.`);
        return [];
      }),
    );
    batch.forEach((run, index) => {
      for (const [system, parts] of passedParts(jobs[index] ?? [])) {
        const runs = taken.get(system) ?? [];
        if (runs.length < wanted) runs.push({ run, jobs: parts });
      }
    });
  }
  const reads = [...taken].flatMap(([system, runs]) =>
    runs.flatMap(({ run, jobs }) => jobs.map((job) => ({ system, run, job }))),
  );
  wouldPass(spent, reads.length, budget, `Reading the logs of ${reads.length} parts`, ADVICE);
  const logs = await pooled(reads, 8, async (read) => ({
    ...read,
    log: await readLog(spent, String(read.job.id)),
  }));

  // Each run's specs summed over its parts; a run with a part whose log is gone is left out. A
  // system with no run left keeps the times it has (while Windows and macOS run only nightly, a
  // day's runs may have none of theirs), so the others are still measured.
  const before = (options.existing ?? readExisting)();
  const seconds = {} as Record<System, Record<string, number>>;
  const measured = {} as Durations["measured"];
  const fresh: System[] = [];
  const missing: System[] = [];
  for (const system of SYSTEMS) {
    const perRun: RunSeconds[] = [];
    const started: string[] = [];
    for (const { run } of taken.get(system) ?? []) {
      const parts = logs.filter((each) => each.system === system && each.run === run);
      if (parts.some((each) => each.log === undefined)) {
        print(`Run ${run.databaseId}'s ${system} logs couldn't all be read: it isn't counted.`);
        continue;
      }
      const total = new Map<string, number>();
      const read = parts.map((part) =>
        specSeconds(part.log ?? "", `${part.job.name} (job ${part.job.id}, run ${run.databaseId})`),
      );
      if (read.some((each) => each === undefined)) {
        print(`Run ${run.databaseId} has a ${system} part that ran no tests: it isn't counted.`);
        continue;
      }
      for (const each of read) {
        for (const [spec, time] of each ?? []) total.set(spec, (total.get(spec) ?? 0) + time);
      }
      perRun.push(total);
      started.push(run.createdAt ?? "");
    }
    if (perRun.length > 0) {
      const sorted = started.toSorted();
      seconds[system] = medians(perRun);
      measured[system] = { runs: perRun.length, from: sorted[0] ?? "", to: sorted.at(-1) ?? "" };
      fresh.push(system);
      print(`${system}: ${perRun.length} runs, ${Object.keys(seconds[system]).length} specs.`);
      continue;
    }
    const kept = before?.seconds[system];
    const keptFrom = before?.measured[system];
    if (kept === undefined || keptFrom === undefined) {
      missing.push(system);
      continue;
    }
    seconds[system] = kept;
    measured[system] = keptFrom;
    print(
      `${system}: no run of the last ${RUNS_LOOKED_AT} had every app part pass; its times are kept, from ${keptFrom.from.slice(0, 10)} to ${keptFrom.to.slice(0, 10)}.`,
    );
  }
  if (fresh.length === 0) {
    throw new Error(
      `No run of the last ${RUNS_LOOKED_AT} had every app part pass on any system: nothing measured, and the file is unchanged.`,
    );
  }
  if (missing.length > 0) {
    throw new Error(
      `No run of the last ${RUNS_LOOKED_AT} had every ${missing.join(" and ")} app part pass, and the file has no times for it to keep: the file is unchanged.`,
    );
  }
  const durations = durationsSchema.parse({ measured, seconds });
  (options.write ?? writeDurations)(durations);
  print(`Wrote ${DURATIONS_FILE}, in ${spent.used()} GitHub API calls.`);
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(messageOf(error));
    process.exitCode = 1;
  });
}
