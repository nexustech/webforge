// Each app E2E spec's time on each system, from CI's logs, for the groups CI runs them in
// (`tools/src/e2e-groups.ts`, #2133). It writes `e2e/app-durations.json`.
//
// It looks through ci.yml's latest completed runs of pull requests and of main's nightly checks,
// newest first (macOS's, which pull requests don't run, from the nightly ones; #2910), for runs
// whose `app-N` parts on a system all passed and ran tests, until it has {@link RUNS} on each
// system. It reads those parts' logs, where Playwright's `list` reporter
// gives each test's time ("ok 8 [app] › app/preview.spec.ts:63:1 › … (4.6s)"; `✓` on Linux),
// sums each spec's tests in each run, and keeps each spec's median over the runs. CI uploads no
// JSON report, so the lines are read as they are, and a result line it can't read stops it,
// naming the job and the line, as does a log whose results don't add up to Playwright's "N passed"
// line: a change of format can't quietly give wrong groups.
//
// Run it again after adding, removing or splitting a spec, and when a look back finds the parts
// of a run far apart (docs/commands.md); then commit the file. A new spec counts as the median
// until then. It measures only the specs passed runs have, so a spec split in a pull request gets
// its new files' times by hand in it, the old spec's split by its tests' times (#2739). Those are
// kept until a measured run has the spec: on macOS, the next night's.
//
// It also prints each app part's slowest run of those against Playwright's limit on its system
// (SUITE_MINUTES in e2e-groups.ts), and warns of any over 75% of it: some runners run a whole
// part far slower than the rest, so a fair share can still meet the limit (#2224). `--check`
// does only that, writing nothing and failing when a part is over, or when a system has no passing
// run of its current groups to measure, for the weekly look back. It reads passing runs only, so a part that ran out of time isn't among them: that one failed its
// run, and a nightly failure is reported on its `found-by/ci` issue (#2215).
//
// Usage (the root "e2e-durations" script):
//   pnpm e2e-durations [--runs <n>] [--max-calls <n>] [--check]
//   --runs <n>       each system's runs to take the median over, 10 by default
//   --max-calls <n>  the most GitHub API calls it may make, 400 by default
//   --check          print each part's headroom, write nothing, and fail when one is over 75%
//                    or a system's is unknown (no passing run of its current groups)
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
// The logs hold test names and timings only; it keeps spec paths and seconds.
//
// What it costs: the two run lists (one call a hundred runs), one call for each run's jobs, eight
// at a time until it has enough runs, and one for each part's log (10 runs of 12 parts is 120): about
// 140 calls when most recent runs passed (135 on 22 Dec), and up to about 200 when it must look
// through many runs with a failed part. It counts each against --max-calls (400), as
// `lib/ci-runs.ts` says.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  appSpecs,
  DURATIONS_FILE,
  type Durations,
  durationsSchema,
  GROUPS,
  readDurations,
  SUITE_MINUTES,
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
  logLineText,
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
const RUNS = 10;

/** The most recent runs of ci.yml it looks through. */
const RUNS_LOOKED_AT = 100;

/**
 * How many of the latest nightly runs it looks through for a system the {@link RUNS_LOOKED_AT} latest
 * runs hold too few of, as macOS, whose parts run only at night and for a release (#2910).
 */
const NIGHTS_LOOKED_AT = 30;

/** The GitHub API calls it may make, by default. */
const MAX_CALLS = 400;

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
    const text = logLineText(line);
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

/** One app part's tests in one run: its seconds summed, for {@link headroom}. */
export type PartTime = {
  readonly system: System;
  /** Its number, and how many parts the run had: specs move between parts as GROUPS changes. */
  readonly part: number;
  readonly of: number;
  readonly seconds: number;
  readonly run: number;
};

/** The share of Playwright's limit a part's slowest run may take before {@link headroom} warns. */
const HEADROOM = 0.75;

/**
 * Each app part's slowest run in `times` against Playwright's limit on its system
 * ({@link SUITE_MINUTES}), a line a part, how many took over {@link HEADROOM} of it, and how many
 * systems' headroom is unknown, each with a closing warning. A
 * runner's speed varies, so a part balanced to a fair share can still meet the limit (#2224).
 *
 * Only runs with the system's {@link GROUPS} parts count: a run from before GROUPS changed ran other
 * groups, under the limit of its day, and is only said to be left out. A system with no such run
 * is unknown: a check that passed on what it never measured would hide it. A part's time is its tests' summed, a little under Playwright's own clock
 * (10–15 s on the slow macOS parts of #2224). Only passing runs are measured, so a part that ran
 * out of time isn't here: it failed its run, and a nightly one is reported on its `found-by/ci`
 * issue (#2215).
 */
export function headroom(
  times: readonly PartTime[],
  lookedAt: number = RUNS_LOOKED_AT,
): {
  readonly lines: string[];
  readonly over: number;
  readonly unknown: number;
} {
  /** A share as a percentage to a tenth, as it's printed and compared. */
  const percent = (share: number) => Math.round(share * 1000) / 10;
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const limit = percent(HEADROOM);
  const lines = [`Each app part's slowest run against Playwright's limit (${limit}% at most):`];
  let over = 0;
  const unknown: System[] = [];
  for (const system of SYSTEMS) {
    const groups = GROUPS[system];
    const minutes = SUITE_MINUTES[system];
    const ours = times.filter((time) => time.system === system);
    const current = ours.filter((time) => time.of === groups);
    const earlier = new Set(ours.filter((time) => time.of !== groups).map((time) => time.run));
    const leftOut =
      earlier.size === 0 ? "" : `; ${plural(earlier.size, "run")} with other groups left out`;
    if (current.length === 0) {
      lines.push(
        `  ${system}: no measured run has its ${groups} parts, so its headroom is unknown${leftOut}.`,
      );
      unknown.push(system);
      continue;
    }
    const runs = new Set(current.map((time) => time.run)).size;
    lines.push(
      `  ${system}: ${plural(runs, "run")} of ${groups} parts, against ${minutes} minutes${leftOut}:`,
    );
    for (let part = 1; part <= groups; part++) {
      const slowest = current
        .filter((time) => time.part === part)
        .reduce<PartTime | undefined>(
          (most, time) => (most === undefined || time.seconds > most.seconds ? time : most),
          undefined,
        );
      if (slowest === undefined) continue;
      const share = percent(slowest.seconds / (minutes * 60));
      const warn = share > limit;
      if (warn) over++;
      lines.push(
        `    app-${part}: ${Math.round(slowest.seconds)} s in run ${slowest.run}, ${share.toFixed(1)}%${warn ? ", over" : ""}`,
      );
    }
  }
  if (over > 0) {
    lines.push(
      `Warning: ${over} part${over === 1 ? "'s" : "s'"} slowest run took over ${limit}% of the limit: rebalance, add a group or raise the limit (#2224).`,
    );
  }
  for (const system of unknown) {
    lines.push(
      `Warning: ${system}'s headroom is unknown: no passing run of its ${GROUPS[system]} parts in the last ${lookedAt} runs and the nightly ones before them.`,
    );
  }
  return { lines, over, unknown: unknown.length };
}

/** What {@link main} runs with: the real `gh`, pauses and files unless a test gives others. */
export type MainOptions = {
  readonly gh?: GhAsync;
  readonly pause?: (ms: number) => Promise<unknown>;
  readonly print?: (line: string) => void;
  readonly write?: (durations: Durations) => void;
  /** The durations as they are, which a system with no run this time keeps. */
  readonly existing?: () => Durations | undefined;
  /** The app's specs on disk: one no measured run has keeps the time it has. */
  readonly specs?: () => readonly string[];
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
    options: {
      runs: { type: "string" },
      "max-calls": { type: "string" },
      check: { type: "boolean" },
    },
  });
  const check = values.check === true;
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
  const finished = (run: Run) => run.conclusion === "success" || run.conclusion === "failure";
  const listed = (await listRuns(spent, { limit: RUNS_LOOKED_AT })).filter(
    (run) => finished(run) && (run.event === "pull_request" || run.event === "schedule"),
  );
  const taken = new Map<System, { run: Run; jobs: Job[] }[]>(SYSTEMS.map((each) => [each, []]));
  const looked = new Set<number>();
  /** Looks through `runs`, newest first, until each of `systems` has enough. */
  const lookThrough = async (runs: readonly Run[], systems: readonly System[]) => {
    const enough = () => systems.every((system) => (taken.get(system)?.length ?? 0) >= wanted);
    for (let at = 0; at < runs.length && !enough(); at += 8) {
      await look(runs.slice(at, at + 8));
    }
  };
  const look = async (batch: readonly Run[]) => {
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
      looked.add(run.databaseId);
      for (const [system, parts] of passedParts(jobs[index] ?? [])) {
        const runs = taken.get(system) ?? [];
        if (runs.length < wanted) runs.push({ run, jobs: parts });
      }
    });
  };
  await lookThrough(
    listed,
    SYSTEMS.filter((system) => system !== "macos"),
  );
  // The nights before them, for a system they hold too few of: macOS, and Windows once most of the
  // merge queue's runs leave it out (#2910).
  const short = SYSTEMS.filter((system) => (taken.get(system)?.length ?? 0) < wanted);
  if (short.length > 0) {
    const nights = await listRuns(spent, { limit: NIGHTS_LOOKED_AT, event: "schedule" });
    await lookThrough(
      nights.filter((run) => finished(run) && !looked.has(run.databaseId)),
      short,
    );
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
  const onDisk = (options.specs ?? (() => appSpecs(join(ROOT, "e2e"))))();
  const seconds = {} as Record<System, Record<string, number>>;
  const measured = {} as Durations["measured"];
  const fresh: System[] = [];
  const missing: System[] = [];
  const times: PartTime[] = [];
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
      read.forEach((each, at) => {
        let sum = 0;
        for (const [spec, time] of each ?? []) {
          total.set(spec, (total.get(spec) ?? 0) + time);
          sum += time;
        }
        const part = appPart(parts[at]?.job.name ?? "")?.part ?? 0;
        times.push({ system, part, of: parts.length, seconds: sum, run: run.databaseId });
      });
      perRun.push(total);
      started.push(run.createdAt ?? "");
    }
    if (perRun.length > 0) {
      const sorted = started.toSorted();
      const now = medians(perRun);
      const kept = onDisk.flatMap((spec) => {
        const time = before?.seconds[system][spec];
        return time === undefined || spec in now ? [] : [[spec, time] as const];
      });
      seconds[system] = Object.fromEntries(
        [...Object.entries(now), ...kept].toSorted(([a], [b]) => (a < b ? -1 : 1)),
      );
      measured[system] = { runs: perRun.length, from: sorted[0] ?? "", to: sorted.at(-1) ?? "" };
      fresh.push(system);
      print(`${system}: ${perRun.length} runs, ${Object.keys(now).length} specs.`);
      if (kept.length > 0) {
        const names = kept.map(([spec]) => spec).join(", ");
        print(`${system}: no measured run has ${names} yet: the time in the file is kept.`);
      }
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
      `${system}: no run of the last ${RUNS_LOOKED_AT}, nor of the nights before them, had every app part pass; its times are kept, from ${keptFrom.from.slice(0, 10)} to ${keptFrom.to.slice(0, 10)}.`,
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
  const room = headroom(times);
  for (const line of room.lines) print(line);
  if (check) {
    print(`Measured in ${spent.used()} GitHub API calls; ${DURATIONS_FILE} is unchanged.`);
    if (room.over > 0 || room.unknown > 0) {
      throw new Error(
        room.over > 0
          ? `An app part's slowest run took over ${HEADROOM * 100}% of its limit.`
          : "A system's headroom is unknown: no passing run of its current groups was measured.",
      );
    }
    return;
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
