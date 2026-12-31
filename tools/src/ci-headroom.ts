// How close CI's jobs, and the single tests in them, come to their limits (#3084): what
// `pnpm e2e-durations --check` prints for the weekly look back. A nightly Storybook job reached its
// limit with nothing having said it was close, as only the app's E2E parts were measured.
//
// It reads the latest runs of pull requests and of main's nightly checks: each job's time from
// GitHub's job list, and the "Long test:" lines (`packages/test-run/src/long-test.ts`) in the logs
// of the latest nights. {@link JOB_LIMITS} names ci.yml's jobs and limits; a test holds the two
// together, so a job added there is measured here.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { type LongTest, readLongTest } from "@webforge/test-run/long-test";
import { SUITE_MINUTES } from "@webforge/tools/e2e-groups";
import { FULL_JOB } from "@webforge/tools/full-pass";
import {
  type Counted,
  jobsOrNone,
  listRuns,
  logLineText,
  pooled,
  type Run,
  readLog,
  type TimedJob,
  timedJobsOf,
  wouldPass,
} from "@webforge/tools/lib/ci-runs";
import { minutesBetween } from "@webforge/tools/lib/stats";

/** The share of its limit from which a job is named, and over which the check fails. */
const NAMED = 2 / 3;
const OVER = 0.75;

/** How many of the latest nights' logs are read for long tests. */
const NIGHTS_READ = 3;

/** How near its limit, in minutes, a job or a suite that didn't finish was stopped by it. */
const AT_LIMIT = 0.5;

/** A kind of job in ci.yml. */
export type JobLimit = {
  /** The jobs' name, without the " (…)" that tells its parts and systems apart. */
  readonly name: string;
  /** Its `timeout-minutes`, by the job's name where that depends on it. */
  readonly minutes: number | ((name: string) => number);
  /** It runs tests, whose log may name long ones. */
  readonly tests?: true;
  /**
   * The step whose tests Playwright stops after {@link SUITE_MINUTES}, before the job's own limit:
   * what's measured, as it's the limit met first. The app's build, under a minute, is in its time.
   */
  readonly suite?: string;
  /** Only some pull requests have it, so the runs read may not. */
  readonly sometimes?: true;
};

/** How many parts a job named "… 2/6)" is split into. */
const partsOf = (name: string) => Number(/(\d+)\)$/.exec(name)?.[1] ?? 0);

/** ci.yml's jobs and their limits, by the jobs' ids there. */
export const JOB_LIMITS: Readonly<Record<string, JobLimit>> = {
  changes: { name: "Changes", minutes: 5 },
  audit: { name: "Dependency audit", minutes: 12 },
  help: { name: "Help pages", minutes: 10 },
  secrets: { name: "Secrets", minutes: 10 },
  check: { name: "Check", minutes: 15 },
  scaffolds: { name: "Scaffolds", minutes: 45 },
  unit: { name: "Unit tests", minutes: 20, tests: true },
  coverage: { name: "Coverage", minutes: 10 },
  // One entry for the three jobs that share the name.
  e2e: {
    name: "E2E",
    minutes: (name) => (name.includes("macos-latest") ? 40 : 35),
    tests: true,
    suite: "Electron E2E tests",
  },
  // Its own time limits (tools/src/e2e-chosen.ts) are well under the job's.
  "e2e-chosen": {
    name: "Chosen E2E",
    minutes: (name) => (name.includes("macos-latest") ? 40 : 35),
    tests: true,
    sometimes: true,
  },
  "export-browsers": {
    name: "Exported site",
    minutes: 35,
    tests: true,
    suite: "The exported site's tests",
  },
  // A full run's six parts have longer than a pull request's four.
  visual: {
    name: "Storybook",
    minutes: (name) => (partsOf(name) === 6 ? 60 : 30),
    tests: true,
  },
  package: { name: "Packaged app", minutes: 35, tests: true },
  "file-transfer": { name: "File transfer servers", minutes: 15 },
  bench: { name: "Benchmarks", minutes: 40 },
  perf: { name: "Performance", minutes: 45 },
};

/** The entry of {@link JOB_LIMITS} for a job called `name`. */
const limitOf = (name: string) =>
  Object.values(JOB_LIMITS).find((limit) => name.split(" (")[0] === limit.name);

/** How long a job or a step took, once it has ended. */
const minutesOf = (ran: Pick<TimedJob, "started_at" | "completed_at"> | undefined) =>
  ran?.started_at && ran.completed_at
    ? minutesBetween(ran.started_at, ran.completed_at)
    : undefined;

/** One job's time against its limit. */
type Time = { readonly minutes: number; readonly limit: number; readonly stopped: boolean };

/**
 * `job`'s time against the limit it meets first, or `undefined` for one that didn't run, or was
 * cancelled before its limit, as a push cancels the run before it.
 */
export function timeOf(job: TimedJob): Time | undefined {
  const entry = limitOf(job.name);
  if (entry === undefined || job.conclusion === null || job.conclusion === "skipped") return;
  const jobLimit = typeof entry.minutes === "number" ? entry.minutes : entry.minutes(job.name);
  const whole = minutesOf(job);
  if (whole === undefined) return;
  if (job.conclusion === "cancelled" || job.conclusion === "timed_out") {
    return whole >= jobLimit - AT_LIMIT
      ? { minutes: whole, limit: jobLimit, stopped: true }
      : undefined;
  }
  const { suite } = entry;
  if (suite === undefined) return { minutes: whole, limit: jobLimit, stopped: false };
  const limit = job.name.includes("macos-latest") ? SUITE_MINUTES.macos : SUITE_MINUTES.linux;
  const step = job.steps.find(
    (each) => each.name.startsWith(suite) && each.conclusion !== "skipped",
  );
  const minutes = minutesOf(step);
  // It failed before its tests: there's nothing to measure.
  if (step === undefined || minutes === undefined) return;
  return {
    minutes,
    limit,
    stopped: step.conclusion === "failure" && minutes >= limit - AT_LIMIT,
  };
}

/** A run and its jobs. */
export type RunJobs = { readonly run: number; readonly jobs: readonly TimedJob[] };

/** Whether a run checked everything, as a night's does: how many parts some jobs have differs. */
const isFull = ({ jobs }: RunJobs) =>
  jobs.some((job) => job.name === FULL_JOB && job.conclusion !== "skipped");

/** A job's kind and system, such as "E2E windows-latest": what its parts share. */
const groupOf = (name: string) =>
  `${limitOf(name)?.name} ${/\((\w+-latest)/.exec(name)?.[1] ?? ""}`;

/** A job that ran, or tried to: one whose matrix was never worked out keeps its name unfilled. */
const ran = (job: TimedJob) =>
  job.conclusion !== "skipped" && !job.name.includes("${{") && limitOf(job.name) !== undefined;

/** Each job's slowest time in the runs that have it as CI is now. */
export type Slowest = Time & { readonly name: string; readonly run: number };

/**
 * The slowest time of each job of `runs`, newest first, and the jobs with none. A job counts only
 * under the names its kind has in the newest run of the same sort, full or not: parts are renamed,
 * and their limits changed, as they're split.
 */
export function slowestTimes(runs: readonly RunJobs[]): {
  readonly slowest: Slowest[];
  readonly unmeasured: string[];
} {
  const slowest = new Map<string, Slowest>();
  const names = new Set<string>();
  for (const sort of [true, false]) {
    /** Each group's names in the newest run that has the group. */
    const current = new Map<string, ReadonlySet<string>>();
    for (const each of runs.filter((run) => isFull(run) === sort)) {
      const jobs = each.jobs.filter(ran);
      for (const [group, own] of Map.groupBy(jobs, (job) => groupOf(job.name))) {
        if (!current.has(group)) current.set(group, new Set(own.map((job) => job.name)));
      }
      for (const job of jobs) {
        if (current.get(groupOf(job.name))?.has(job.name) !== true) continue;
        names.add(job.name);
        const time = timeOf(job);
        const most = slowest.get(job.name);
        if (time === undefined) continue;
        const share = (of: Time) => (of.stopped ? 1 : 0) + of.minutes / of.limit;
        if (most === undefined || share(time) > share(most)) {
          slowest.set(job.name, { ...time, name: job.name, run: each.run });
        }
      }
    }
  }
  const missing = Object.values(JOB_LIMITS).filter(
    (limit) => !limit.sometimes && ![...names].some((name) => limitOf(name) === limit),
  );
  return {
    slowest: [...slowest.values()].toSorted((a, b) => b.minutes / b.limit - a.minutes / a.limit),
    unmeasured: [
      ...missing.map((limit) => limit.name),
      ...[...names].filter((name) => !slowest.has(name)).toSorted(),
    ],
  };
}

/** A job's log, with the job's name. */
export type JobLog = { readonly job: string; readonly log: string };

/** A long test, and the job it took longest in, which says the system. */
export type SlowTest = LongTest & { readonly job: string };

/** The long tests `logs` name, each once at its longest, those nearest their limits first. */
export function longTests(logs: readonly JobLog[]): SlowTest[] {
  const found = new Map<string, SlowTest>();
  for (const { job, log } of logs) {
    for (const line of log.split("\n")) {
      const test = readLongTest(logLineText(line));
      if (test === undefined) continue;
      const before = found.get(test.title);
      if (before === undefined || test.seconds / test.limit > before.seconds / before.limit) {
        found.set(test.title, { ...test, job });
      }
    }
  }
  return [...found.values()].toSorted((a, b) => b.seconds / b.limit - a.seconds / a.limit);
}

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

/** The report's lines, and what's wrong, each a sentence's end: none when all is well. */
export function headroomReport(
  runs: readonly RunJobs[],
  tests: readonly SlowTest[],
): { readonly lines: string[]; readonly problems: string[] } {
  const { slowest, unmeasured } = slowestTimes(runs);
  const near = slowest.filter((each) => each.stopped || each.minutes / each.limit >= NAMED);
  const stopped = near.filter((each) => each.stopped);
  const over = near.filter((each) => !each.stopped && each.minutes / each.limit > OVER);
  const lines = [
    `CI's jobs against their limits: each one's slowest of ${runs.length} runs, from ${percent(NAMED)} of it.`,
    ...near.map((each) => {
      const said = each.stopped ? ", stopped there" : over.includes(each) ? ", over" : "";
      return `  ${each.name}: ${each.minutes.toFixed(1)} of ${each.limit} minutes, ${percent(each.minutes / each.limit)}, in run ${each.run}${said}`;
    }),
    `  ${slowest.length - near.length} others took less.`,
    ...unmeasured.map((name) => `  ${name}: no run to measure.`),
    tests.length === 0
      ? "No test took half of its own limit in the latest nights."
      : "Tests that took half of their own limit or more in the latest nights:",
    ...tests.map(
      (test) =>
        `  ${test.seconds} of ${test.limit} s, ${percent(test.seconds / test.limit)}, in ${test.job}: ${test.title}`,
    ),
  ];
  const problem = (jobs: readonly unknown[], what: string) =>
    jobs.length === 0 ? [] : [`${jobs.length} ${jobs.length === 1 ? "job" : "jobs"} ${what}`];
  return {
    lines,
    problems: [
      ...problem(stopped, "stopped at the limit"),
      ...problem(over, `took over ${OVER * 100}% of the limit`),
      ...problem(unmeasured, "had no run to measure"),
    ],
  };
}

/** Reads `wanted` runs of each sort and the latest nights' logs, then gives {@link headroomReport}. */
export async function measureHeadroom(
  spent: Counted,
  options: {
    readonly wanted: number;
    readonly budget: number;
    readonly advice: string;
    readonly print: (line: string) => void;
  },
): Promise<ReturnType<typeof headroomReport>> {
  const { wanted, budget, advice, print } = options;
  // Cancelled runs too: a job stopped at its limit ends its run as cancelled.
  const listed = async (event: string) =>
    (await listRuns(spent, { limit: wanted, event })).filter((run) => run.conclusion !== "skipped");
  const nights = await listed("schedule");
  const runs = [...(await listed("pull_request")), ...nights].toSorted(
    (a, b) => b.databaseId - a.databaseId,
  );
  wouldPass(spent, runs.length, budget, "Listing the runs' jobs", advice);
  const read = await pooled(runs, 8, async (run: Run): Promise<RunJobs> => {
    const jobs = await jobsOrNone(timedJobsOf, spent, run, print);
    return { run: run.databaseId, jobs };
  });
  const latest = new Set(nights.slice(0, NIGHTS_READ).map((run) => run.databaseId));
  const testJobs = read
    .filter((each) => latest.has(each.run))
    .flatMap((each) => each.jobs)
    .filter((job) => ran(job) && limitOf(job.name)?.tests === true);
  wouldPass(spent, testJobs.length, budget, "Reading the nights' logs", advice);
  const logs = await pooled(testJobs, 8, async (job) => {
    const log = await readLog(spent, String(job.id));
    if (log === undefined) print(`${job.name}'s log (job ${job.id}) couldn't be read.`);
    return { job: job.name, log: log ?? "" };
  });
  return headroomReport(read, longTests(logs));
}
