// What CI's openings cost (#1625, #1809, #1560): the `[steps]` and `[work]` lines the E2E suite
// prints for every timed opening, collected from the logs of CI's runs since a date and summed up.
//
// - `[steps]` (`e2e/app/steps.ts`, #1560): each step main timed after Create, with its ms. The
//   report gives each step's median, p90 and slowest, counts the openings with a step over 200 ms
//   and over 1 s, and lists the 20 slowest by run, job and what was opened: where a wait was.
// - `[work]` (`e2e/app/budget.ts`, #1466): an opening's CPU-seconds against its budget, and its
//   wall clock against its backstop. The report gives each opening's medians and slowest, and how
//   close it came to its budget.
//
// Usage (the root "ci-openings" script):
//   pnpm ci-openings --since 2026-11-30 [--os windows] [--what Photographer] [--until 2026-12-02]
//   --since <date>  the first day (UTC) of the CI runs to read, as YYYY-MM-DD or a full ISO time
//   --until <date>  the last moment (UTC) to read, now by default
//   --os <name>     only the E2E jobs on that system: windows, ubuntu or macos
//   --what <text>   only the openings whose name holds the text
//   --max-calls <n> the most GitHub API calls it may make, 800 by default (#1903)
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
// It reads the logs of completed runs of ci.yml only, eight at a time, and prints Markdown that
// can go on an issue as it is. Logs hold only test names and timings: nothing of a site's content.
//
// What it costs (#1903): the account's API calls, 5,000 an hour, are shared by every session on
// the machine, and a week's window once took them all. It reads the run list (counted as its 10
// pages), one call for each run's jobs (more for a run with over 100) and one for each E2E job's
// log: a day on one system is about 500 calls, a day on all three about 1,500. Every call counts
// against --max-calls, a retry and each page included, and it stops when they're spent. Before
// each stage it works out the stage's first tries, and stops if they'd pass the budget; before the
// first call it stops if the budget would leave fewer than 1,000 of the hour's calls for the rest.
// A server error (5xx) or a dropped connection is tried twice more, 3 s and 10 s later; a refusal
// (4xx) isn't.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { z } from "zod";

/** A step main timed in an opening, with its ms. */
export type Step = { readonly step: string; readonly ms: number };

/** Where a line came from: its run, and the job's name. */
export type Source = { readonly run: string; readonly job: string };

/** An opening's `[steps]` line: what was opened, and each step's time. */
export type Steps = Source & { readonly what: string; readonly steps: readonly Step[] };

/** An opening's `[work]` line: its CPU-seconds and wall clock, each against its budget. */
export type Work = Source & {
  readonly what: string;
  readonly cpuSeconds: number;
  readonly cpuBudget: number;
  readonly wallMs: number;
  readonly wallBudget: number;
};

/** A set of numbers summed up: how many, their median, their 90th percentile and the largest. */
export type Spread = {
  readonly count: number;
  readonly median: number;
  readonly p90: number;
  readonly max: number;
};

/** A step slower than this is listed, with its opening. */
export const SLOW_MS = 200;

/** A step slower than this is a stall (#1625's criterion). */
export const STALL_MS = 1000;

/** The most openings with a slow step that are listed, slowest first. */
export const LISTED = 20;

const STEPS_LINE =
  /\[steps\] (.+?): Each step after Create, its ms \(and when it ended, after Create\): (.+)$/;
const STEP = /(.+?) (\d+(?:\.\d+)?) \(\+-?\d+\)(?:, |$)/g;
const WORK_LINE =
  /\[work\] (.+?): (\d+(?:\.\d+)?) CPU-s of (\d+(?:\.\d+)?) .*, (\d+) ms of (\d+)(?:;.*)?$/;

/** The `[steps]` line in `line`, or undefined if it holds none (or one with no steps). */
export function parseSteps(line: string, source: Source): Steps | undefined {
  const found = STEPS_LINE.exec(line.trimEnd());
  if (found === null) return undefined;
  const [, what = "", list = ""] = found;
  const steps = [...list.matchAll(STEP)].map(([, step = "", ms = "0"]) => ({
    step: step.trim(),
    ms: Number(ms),
  }));
  return steps.length === 0 ? undefined : { ...source, what, steps };
}

/** The `[work]` line of an opening in `line`, or undefined if it holds none. */
export function parseWork(line: string, source: Source): Work | undefined {
  const found = WORK_LINE.exec(line.trimEnd());
  if (found === null) return undefined;
  const [, what = "", cpu = "0", cpuBudget = "0", wall = "0", wallBudget = "0"] = found;
  return {
    ...source,
    what,
    cpuSeconds: Number(cpu),
    cpuBudget: Number(cpuBudget),
    wallMs: Number(wall),
    wallBudget: Number(wallBudget),
  };
}

/** Every `[steps]` and `[work]` line in a job's log. */
export function linesOf(log: string, source: Source): { steps: Steps[]; work: Work[] } {
  const steps: Steps[] = [];
  const work: Work[] = [];
  for (const line of log.split(/\r?\n/)) {
    const opened = parseSteps(line, source);
    if (opened !== undefined) steps.push(opened);
    const cost = parseWork(line, source);
    if (cost !== undefined) work.push(cost);
  }
  return { steps, work };
}

/** `values` summed up; all zeros when there are none. */
export function spread(values: readonly number[]): Spread {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (share: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  if (sorted.length === 0) return { count: 0, median: 0, p90: 0, max: 0 };
  const middle = sorted.length / 2;
  const median = Number.isInteger(middle)
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[Math.floor(middle)] ?? 0);
  return { count: sorted.length, median, p90: at(0.9) ?? 0, max: sorted.at(-1) ?? 0 };
}

/** `n` rounded for a table: one decimal under 100, none above. */
const shown = (n: number) => (n < 100 ? n.toFixed(1) : Math.round(n).toLocaleString("en-GB"));

/** Groups `items` by `key`, in the order each key is first met. */
function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return groups;
}

/** The report: each step's spread, the slow openings, and each opening's cost against budget. */
export function report(steps: readonly Steps[], work: readonly Work[]): string {
  const out: string[] = [];
  out.push(`**Openings with steps:** ${steps.length}. **With a cost:** ${work.length}.`, "");

  if (steps.length > 0) {
    out.push("| Step | Openings | Median ms | p90 | Slowest |", "| --- | --- | --- | --- | --- |");
    const byStep = groupBy(
      steps.flatMap((opening) => opening.steps),
      (step) => step.step,
    );
    for (const [name, each] of byStep) {
      const { count, median, p90, max } = spread(each.map((step) => step.ms));
      out.push(`| ${name} | ${count} | ${shown(median)} | ${shown(p90)} | ${shown(max)} |`);
    }
    const slow = steps
      .map((opening) => ({ opening, worst: Math.max(...opening.steps.map((step) => step.ms)) }))
      .filter(({ worst }) => worst > SLOW_MS)
      .toSorted((a, b) => b.worst - a.worst);
    const stalls = slow.filter(({ worst }) => worst > STALL_MS).length;
    const share = (n: number) => ((100 * n) / steps.length).toFixed(1);
    out.push(
      "",
      `**A step over ${SLOW_MS} ms:** ${slow.length} openings (${share(slow.length)}%). **Over ${STALL_MS} ms:** ${stalls} (${share(stalls)}%).`,
    );
    for (const { opening } of slow.slice(0, LISTED)) {
      const over = opening.steps
        .filter((step) => step.ms > SLOW_MS)
        .map((step) => `${step.step} ${shown(step.ms)}`)
        .join(", ");
      out.push(`- ${opening.what}: ${over} (run ${opening.run}, ${opening.job})`);
    }
    if (slow.length > LISTED) out.push(`- and ${slow.length - LISTED} more`);
  }

  if (work.length > 0) {
    out.push(
      "",
      "| Opening | Openings | CPU-s median | p90 | Most | Most of its budget | Wall ms median | Slowest | Misses |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const [what, each] of groupBy(work, (cost) => cost.what)) {
      const cpu = spread(each.map((cost) => cost.cpuSeconds));
      const wall = spread(each.map((cost) => cost.wallMs));
      const share = Math.max(...each.map((cost) => cost.cpuSeconds / cost.cpuBudget));
      const misses = each.filter(
        (cost) => cost.cpuSeconds > cost.cpuBudget || cost.wallMs > cost.wallBudget,
      ).length;
      out.push(
        `| ${what} | ${cpu.count} | ${cpu.median.toFixed(2)} | ${cpu.p90.toFixed(2)} | ${cpu.max.toFixed(2)} | ${Math.round(100 * share)}% | ${shown(wall.median)} | ${shown(wall.max)} | ${misses} |`,
      );
    }
  }
  return out.join("\n");
}

/** The systems an E2E job runs on, by the name `--os` takes. */
const SYSTEMS = { windows: "windows-latest", ubuntu: "ubuntu-latest", macos: "macos-latest" };

/** Whether a job is one of the E2E suite's, on `os` when given. */
export function isE2eJob(name: string, os?: keyof typeof SYSTEMS): boolean {
  return os === undefined ? name.startsWith("E2E (") : name.startsWith(`E2E (${SYSTEMS[os]},`);
}

/** The most runs read: `gh run list`'s own limit. */
export const RUN_LIMIT = 1000;

/**
 * Whether `gh run list` gave as many runs as it was asked for, so older ones in the window were
 * left out. Judged on everything it listed, before cancelled and skipped runs are dropped: a list
 * cut at the limit with any of those in it would otherwise look whole.
 */
export function cutShort(listed: number): boolean {
  return listed >= RUN_LIMIT;
}

const runsSchema = z.array(z.object({ databaseId: z.number(), conclusion: z.string() }));
const jobSchema = z.object({ id: z.number(), name: z.string(), conclusion: z.string().nullable() });

/** A run's job, as {@link readJobsPage} reads it. */
export type Job = z.infer<typeof jobSchema>;

/** The jobs a page of a run's job list holds at most. */
export const JOBS_PAGE = 100;

/** What `gh run list --limit 1000` costs at most: its pages of 100 runs (#1903). */
export const RUN_LIST_CALLS = Math.ceil(RUN_LIMIT / 100);

/**
 * One page of a run's jobs, as `gh api …/jobs?per_page=100&page=<n> --jq '{total: .total_count,
 * jobs: [.jobs[] | {id, name, conclusion}]}'` gives it: a run re-run a few times has more than one.
 */
export function readJobsPage(page: string): { total: number; jobs: Job[] } {
  return z.object({ total: z.number(), jobs: z.array(jobSchema) }).parse(JSON.parse(page));
}

/** Runs `gh` with `args` and gives what it printed; injected in tests. */
export type Gh = (args: readonly string[]) => Promise<string>;

/** The calls one run may make, and how many of the hour's it leaves for every other session. */
export const BUDGET = { calls: 800, reserve: 1000 } as const;

/** How long it waits before trying a failed call again: twice, then it gives up. */
export const RETRY_PAUSES_MS: readonly number[] = [3000, 10_000];

/**
 * Whether a failed call is worth trying again: a server error (5xx) or a dropped connection. A
 * refusal (4xx: a log no longer kept, or the rate limit) would only fail again.
 */
export function retryable(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  if (/HTTP 4\d\d/.test(text)) return false;
  return /HTTP 5\d\d|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|connection reset/i.test(text);
}

/** Thrown when a call would pass the budget: the run stops, saying so. */
export class BudgetSpent extends Error {}

/** A {@link Gh} that counts its calls: see {@link counted}. */
export type Counted = {
  /** Runs `gh` with `args`, counted as `weight` calls a try (`gh run list`'s pages: 10). */
  readonly call: (args: readonly string[], weight?: number) => Promise<string>;
  readonly used: () => number;
};

/**
 * `gh`, counting every call against `budget`, each retry included, and trying a
 * {@link retryable} failure again after each of {@link RETRY_PAUSES_MS}. It refuses a call past
 * the budget, with {@link BudgetSpent}.
 */
export function counted(
  gh: Gh,
  budget: number,
  pause: (ms: number) => Promise<unknown> = sleep,
): Counted {
  let used = 0;
  const charge = (calls: number) => {
    if (used + calls > budget) {
      throw new BudgetSpent(
        `Stopped at the budget of ${budget} GitHub API calls, retries included: give a shorter window, --os, or --max-calls.`,
      );
    }
    used += calls;
  };
  const call = async (args: readonly string[], weight = 1) => {
    for (let attempt = 0; ; attempt++) {
      charge(weight);
      try {
        return await gh(args);
      } catch (error) {
        const wait = RETRY_PAUSES_MS[attempt];
        if (wait === undefined || !retryable(error)) throw error;
        await pause(wait);
      }
    }
  };
  return { call, used: () => used };
}

/** Runs the real `gh` with `args`, never through a shell. */
const realGh: Gh = (args) =>
  new Promise((done, failed) => {
    execFile("gh", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }, (error, stdout) =>
      error === null ? done(stdout) : failed(error),
    );
  });

/** `work` over `items`, `limit` at a time, in their order. */
async function pooled<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const at = next++;
      results[at] = await work(items[at] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** What {@link main} runs with: the real `gh` and pauses unless a test gives others. */
export type MainOptions = {
  readonly gh?: Gh;
  readonly pause?: (ms: number) => Promise<unknown>;
  readonly print?: (line: string) => void;
};

/** Stops with `why` before a stage whose first tries would pass the budget. */
function wouldPass(spent: Counted, calls: number, budget: number, stage: string): void {
  if (spent.used() + calls > budget) {
    throw new BudgetSpent(
      `${stage} would take ${calls} more GitHub API calls, ${spent.used() + calls} in all, past the budget of ${budget}: give a shorter window, --os, or --max-calls.`,
    );
  }
}

/** Collects and prints the report for the arguments `argv`. */
export async function main(argv: readonly string[], options: MainOptions = {}): Promise<void> {
  const print = options.print ?? console.log;
  const { values } = parseArgs({
    args: [...argv],
    options: {
      since: { type: "string" },
      until: { type: "string" },
      os: { type: "string" },
      what: { type: "string" },
      "max-calls": { type: "string" },
    },
  });
  const os = z
    .enum(["windows", "ubuntu", "macos"], { error: "--os is windows, ubuntu or macos" })
    .optional()
    .parse(values.os);
  const date = (option: string) =>
    z.string({ error: `${option} <date> is needed, as YYYY-MM-DD` }).regex(/^\d{4}-\d{2}-\d{2}/, {
      error: `${option} is a date, as YYYY-MM-DD or a full ISO time`,
    });
  const since = date("--since").parse(values.since);
  const until = values.until === undefined ? "*" : date("--until").parse(values.until);
  const budget = z.coerce
    .number({ error: "--max-calls is a number of calls" })
    .int()
    .positive()
    .parse(values["max-calls"] ?? BUDGET.calls);
  const gh = options.gh ?? realGh;

  // The hour's calls are shared: this run may not leave fewer than the reserve for the rest.
  const [remaining = 0, reset = 0] = (
    await gh(["api", "rate_limit", "--jq", ".resources.core.remaining, .resources.core.reset"])
  )
    .trim()
    .split(/\s+/)
    .map(Number);
  if (remaining < budget + BUDGET.reserve) {
    throw new BudgetSpent(
      `${remaining} of the hour's GitHub API calls are left, shared by every session here: a budget of ${budget} would leave fewer than ${BUDGET.reserve}. Wait until ${new Date(reset * 1000).toISOString()}, or lower --max-calls.`,
    );
  }
  const spent = counted(gh, budget, options.pause);
  const listed = runsSchema.parse(
    JSON.parse(
      await spent.call(
        [
          "run",
          "list",
          "--workflow",
          "ci.yml",
          "--status",
          "completed",
          "--limit",
          String(RUN_LIMIT),
          "--created",
          `${since}..${until}`,
          "--json",
          "databaseId,conclusion",
        ],
        RUN_LIST_CALLS,
      ),
    ),
  );
  const runs = listed
    .filter((run) => run.conclusion === "success" || run.conclusion === "failure")
    .map((run) => String(run.databaseId));
  wouldPass(spent, runs.length, budget, `Listing the jobs of ${runs.length} runs`);
  const jobsOf = async (run: string): Promise<Job[]> => {
    const jobs: Job[] = [];
    for (let page = 1; ; page++) {
      const read = readJobsPage(
        await spent.call([
          "api",
          `repos/{owner}/{repo}/actions/runs/${run}/jobs?per_page=${JOBS_PAGE}&filter=all&page=${page}`,
          "--jq",
          "{total: .total_count, jobs: [.jobs[] | {id, name, conclusion}]}",
        ]),
      );
      jobs.push(...read.jobs);
      if (read.jobs.length < JOBS_PAGE || jobs.length >= read.total) return jobs;
    }
  };
  const jobs = (
    await pooled(runs, 8, async (run) =>
      (
        await jobsOf(run)
      )
        .filter(
          (job) =>
            isE2eJob(job.name, os) &&
            (job.conclusion === "success" || job.conclusion === "failure"),
        )
        .map((job) => ({ run, job: job.name, id: String(job.id) })),
    )
  ).flat();
  wouldPass(spent, jobs.length, budget, `Reading the logs of ${jobs.length} E2E jobs`);
  // A log GitHub no longer has, or won't give, is counted and said, never taken as no openings.
  // Over the budget, the run stops instead: a partial report would look whole.
  const readLog = (id: string) =>
    // A log prints colours, which `gh api` won't pass on without being told to.
    spent
      .call(["api", "--allow-escape-sequences", `repos/{owner}/{repo}/actions/jobs/${id}/logs`])
      .catch((error: unknown) => {
        if (error instanceof BudgetSpent) throw error;
        return undefined;
      });
  const logs = await pooled(jobs, 8, async ({ run, job, id }) => {
    const log = await readLog(id);
    return log === undefined ? undefined : linesOf(log, { run, job });
  });
  const found = logs.filter((each) => each !== undefined);
  const named = <T extends { readonly what: string }>(items: T[]) =>
    values.what === undefined
      ? items
      : items.filter((item) => item.what.includes(values.what ?? ""));
  print(
    `From ${runs.length} runs of ci.yml and ${jobs.length} E2E jobs${os === undefined ? "" : ` on ${os}`}, in ${spent.used()} GitHub API calls.`,
  );
  if (cutShort(listed.length)) {
    print(`Only the latest ${RUN_LIMIT} runs were read: give a later --since or an --until.`);
  }
  const unread = jobs.length - found.length;
  if (unread > 0) {
    print(
      `${unread === 1 ? "1 job's log" : `${unread} jobs' logs`} couldn't be read, and ${unread === 1 ? "isn't" : "aren't"} counted.`,
    );
  }
  print("");
  print(
    report(named(found.flatMap((each) => each.steps)), named(found.flatMap((each) => each.work))),
  );
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(
      error instanceof z.ZodError
        ? z.prettifyError(error)
        : error instanceof Error
          ? error.message
          : error,
    );
    process.exitCode = 1;
  });
}
