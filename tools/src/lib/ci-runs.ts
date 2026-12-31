// Reading CI's runs, jobs and logs through GitHub's CLI within a budget of API calls (#1903), for
// the scripts that read CI's logs: `ci-openings.ts`, `e2e-durations.ts` (#2133),
// `report-nightly-failures.ts` and `lib/branch-run.ts` (#2951, #3037).
//
// The account's API calls, 5,000 an hour, are shared by every session on the machine. A script
// counts every call against its budget ({@link counted}), a retry and each page included, checks
// before each stage that its first tries fit ({@link wouldPass}), and before its first call that
// the budget leaves {@link BUDGET}'s reserve for the rest ({@link checkReserve}). A server error
// (5xx) or a dropped connection is tried twice more, 3 s and 10 s later; a refusal (4xx) isn't.

import { setTimeout as sleep } from "node:timers/promises";
import type { GhAsync } from "@webforge/tools/lib/gh";
import { z } from "zod";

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

/** A run as `gh run list --json databaseId,conclusion,createdAt,event` gives it. */
const runSchema = z.object({
  databaseId: z.number(),
  conclusion: z.string(),
  createdAt: z.iso.datetime().optional(),
  event: z.string().optional(),
});

/** A completed run of ci.yml, as {@link listRuns} gives it. */
export type Run = z.infer<typeof runSchema>;
const jobSchema = z.object({ id: z.number(), name: z.string(), conclusion: z.string().nullable() });

/** A run's job, as {@link readJobsPage} reads it. */
export type Job = z.infer<typeof jobSchema>;

/** The jobs a page of a run's job list holds at most. */
const JOBS_PAGE = 100;

/**
 * One page of a run's jobs, as `gh api …/jobs?per_page=100&page=<n> --jq '{total: .total_count,
 * jobs: [.jobs[] | {id, name, conclusion}]}'` gives it: a run re-run a few times has more than one.
 */
export function readJobsPage(page: string): { total: number; jobs: Job[] } {
  return z.object({ total: z.number(), jobs: z.array(jobSchema) }).parse(JSON.parse(page));
}

/** The calls one run may make, and how many of the hour's it leaves for every other session. */
export const BUDGET = { calls: 800, reserve: 1000 } as const;

/** How long it waits before trying a failed call again: twice, then it gives up. */
export const RETRY_PAUSES_MS: readonly number[] = [3000, 10_000];

/** A dropped connection: Node's words for it, then those of `gh`, which is written in Go. */
const DROPPED =
  /ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|connection reset|error connecting to|dial tcp|i\/o timeout|TLS handshake timeout|forcibly closed by the remote host/i;

/**
 * Whether a failed call is worth trying again: a server error (5xx) or a dropped connection. A
 * refusal (4xx: a log no longer kept, or the rate limit) would only fail again.
 */
export function retryable(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  if (/HTTP 4\d\d/.test(text)) return false;
  return /HTTP 5\d\d/.test(text) || DROPPED.test(text);
}

/** Thrown when a call would pass the budget: the run stops, saying so. */
export class BudgetSpent extends Error {}

/** A {@link GhAsync} that counts its calls: see {@link counted}. */
export type Counted = {
  /** Runs `gh` with `args`, counted as `weight` calls a try (`gh run list`'s pages: 10). */
  readonly call: (args: readonly string[], weight?: number) => Promise<string>;
  readonly used: () => number;
};

/**
 * `gh`, counting every call against `budget`, each retry included, and trying a
 * {@link retryable} failure again after each of {@link RETRY_PAUSES_MS}. It refuses a call past
 * the budget, with {@link BudgetSpent}, saying what to do: `advice`, in the script's own options.
 */
export function counted(
  gh: GhAsync,
  budget: number,
  advice: string,
  pause: (ms: number) => Promise<unknown> = sleep,
): Counted {
  let used = 0;
  const charge = (calls: number) => {
    if (used + calls > budget) {
      throw new BudgetSpent(
        `Stopped at the budget of ${budget} GitHub API calls, retries included: ${advice}.`,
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

/** `work` over `items`, `limit` at a time, in their order. */
export async function pooled<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
) {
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

/**
 * Stops before a stage whose first tries, `calls` of them, would pass the budget, saying what
 * `stage` is and what to do (`advice`).
 */
export function wouldPass(
  spent: Counted,
  calls: number,
  budget: number,
  stage: string,
  advice: string,
): void {
  if (spent.used() + calls > budget) {
    throw new BudgetSpent(
      `${stage} would take ${calls} more GitHub API calls, ${spent.used() + calls} in all, past the budget of ${budget}: ${advice}.`,
    );
  }
}

/**
 * Stops before a script's first call when a budget of `budget` calls would leave fewer than
 * {@link BUDGET}'s reserve of the hour's calls for every other session.
 */
export async function checkReserve(gh: GhAsync, budget: number): Promise<void> {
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
}

/**
 * The completed runs of ci.yml, newest first, up to `limit` (at most {@link RUN_LIMIT}), created
 * in `created` when given (`<since>..<until>`, as `gh run list --created` takes it), and started by
 * `event` when given.
 */
export async function listRuns(
  spent: Counted,
  options: { readonly limit: number; readonly created?: string; readonly event?: string },
): Promise<Run[]> {
  const created = options.created === undefined ? [] : ["--created", options.created];
  const event = options.event === undefined ? [] : ["--event", options.event];
  return z
    .array(runSchema)
    .parse(
      JSON.parse(
        await spent.call(
          [
            ...["run", "list", "--workflow", "ci.yml", "--status", "completed"],
            ...[
              "--limit",
              String(options.limit),
              ...created,
              ...event,
              "--json",
              "databaseId,conclusion,createdAt,event",
            ],
          ],
          Math.ceil(options.limit / 100),
        ),
      ),
    );
}

/** The pages of CI run `run`'s job list, each job's `fields`, read by `read`, one at a time. */
async function jobPages<T>(
  spent: Counted,
  run: string,
  fields: string,
  read: (page: string) => { readonly total: number; readonly jobs: readonly T[] },
): Promise<T[]> {
  const jobs: T[] = [];
  for (let page = 1; ; page++) {
    const { total, jobs: found } = read(
      await spent.call([
        "api",
        `repos/{owner}/{repo}/actions/runs/${run}/jobs?per_page=${JOBS_PAGE}&filter=all&page=${page}`,
        "--jq",
        `{total: .total_count, jobs: [.jobs[] | {${fields}}]}`,
      ]),
    );
    jobs.push(...found);
    if (found.length < JOBS_PAGE || jobs.length >= total) return jobs;
  }
}

/** Every job of CI run `run`, a page of {@link JOBS_PAGE} at a time. */
export const jobsOf = (spent: Counted, run: string): Promise<Job[]> =>
  jobPages(spent, run, "id, name, conclusion", readJobsPage);

const ranSchema = z.object({
  name: z.string(),
  conclusion: z.string().nullable(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
});
const timedJobSchema = ranSchema.extend({ id: z.number(), steps: z.array(ranSchema) });

/** A run's job with when it and its steps ran, as {@link timedJobsOf} reads it. */
export type TimedJob = z.infer<typeof timedJobSchema>;

/** Every job of CI run `run`, as {@link jobsOf}, with when it and its steps ran. */
export const timedJobsOf = (spent: Counted, run: string): Promise<TimedJob[]> => {
  const times = "name, conclusion, started_at, completed_at";
  return jobPages(spent, run, `id, ${times}, steps: [.steps[] | {${times}}]`, (page) =>
    z.object({ total: z.number(), jobs: z.array(timedJobSchema) }).parse(JSON.parse(page)),
  );
};

/**
 * `run`'s jobs by `read` ({@link jobsOf} or {@link timedJobsOf}), or none when GitHub won't list
 * them (a 502 after the retries), said through `print`. A spent budget throws, as for a log.
 */
export async function jobsOrNone<T>(
  read: (spent: Counted, run: string) => Promise<T[]>,
  spent: Counted,
  run: Run,
  print: (line: string) => void,
): Promise<T[]> {
  try {
    return await read(spent, String(run.databaseId));
  } catch (error) {
    if (error instanceof BudgetSpent) throw error;
    print(`Run ${run.databaseId}'s jobs couldn't be listed: it isn't counted.`);
    return [];
  }
}

/**
 * The `gh` arguments that read job `id`'s log. A log prints colours, which `gh api` won't pass on
 * without being told to.
 */
export function logArgs(id: string | number): string[] {
  return ["api", "--allow-escape-sequences", `repos/{owner}/{repo}/actions/jobs/${id}/logs`];
}

/**
 * Job `id`'s log, or `undefined` when GitHub no longer has it or won't give it, for the caller to
 * count and say. A spent budget throws instead: a partial report would look whole.
 */
export function readLog(spent: Counted, id: string): Promise<string | undefined> {
  return spent.call(logArgs(id)).catch((error: unknown) => {
    if (error instanceof BudgetSpent) throw error;
    return undefined;
  });
}

const ESCAPES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

/**
 * A log line's text: without its colours, a trailing carriage return, the job's and step's names
 * (`gh run view --log` puts them first, each ending in a tab) or GitHub's time stamp.
 */
export function logLineText(line: string): string {
  const plain = line.replace(ESCAPES, "").replace(/\r$/, "");
  return plain
    .slice(plain.lastIndexOf("\t") + 1)
    .replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/, "");
}

/**
 * The tests a job's log says failed: Playwright's list under its "N failed" line, and Vitest's
 * `FAIL` lines, in order, each once.
 */
export function failedTests(log: string): string[] {
  const lines = log.split("\n").map(logLineText);
  const tests: string[] = [];
  let playwright = false;
  for (const line of lines) {
    if (/^\s+\d+ failed\s*$/.test(line)) {
      playwright = true;
      continue;
    }
    // Playwright draws a line after a title, up to the window's width.
    const listed = /^\s+(\[[^\]]+\] › .+?)(?:\s+─+)?\s*$/.exec(line);
    if (playwright && listed?.[1] !== undefined) {
      tests.push(listed[1]);
      continue;
    }
    playwright = false;
    const vitest = /^\s*FAIL\s+(.+?)\s*$/.exec(line);
    if (vitest?.[1] !== undefined) tests.push(vitest[1].replace(/\s{2,}/g, " "));
  }
  return [...new Set(tests)];
}
