// Starting ci.yml for the branch checked out and waiting for the run (#2951, #3037), for the
// commands that have GitHub do heavy work in place of this computer: `visual-github.ts` and
// `e2e-github.ts`. Imported as `@webforge/tools/lib/branch-run`.

import {
  type Counted,
  failedTests,
  logLineText,
  readLog,
  retryable,
} from "@webforge/tools/lib/ci-runs";
import { commitSha } from "@webforge/tools/lib/gh";
import { type Git, remoteCommit } from "@webforge/tools/lib/git";
import { messageOf } from "@webforge/tools/lib/run";
import { z } from "zod";

const REPO = "repos/{owner}/{repo}";

/**
 * The API version a run is started with: from this one on, GitHub answers with the run's id,
 * which older versions give only when asked (`return_run_details`, gone in this one).
 */
export const API_VERSION = "2026-03-10";

/** How often it asks how the jobs go: a call of the 5,000 an hour that every session shares. */
const POLL_MS = 60_000;

/** How long it waits: a queue as long as the worst seen (26 minutes) and a job's limit, up to 45. */
const WAIT_MS = 90 * 60_000;

/** The most failed tests listed for a job. */
const MAX_TESTS = 20;

/** Why a command stopped, in words for whoever ran it. */
export class Stopped extends Error {}

/** What the commands work with: the real ones, or a test's. */
export interface BranchIo {
  readonly git: Git;
  readonly gh: Counted;
  readonly log: (line: string) => void;
  readonly pause: (ms: number) => Promise<unknown>;
  readonly now: () => number;
}

const startedSchema = z.object({ workflow_run_id: z.number().int().positive() });

const runSchema = z.object({
  status: z.string(),
  conclusion: z.string().nullable(),
  head_sha: commitSha,
  html_url: z.url(),
});
export type BranchRun = z.infer<typeof runSchema>;

const jobsSchema = z.array(
  z.object({
    id: z.number(),
    name: z.string(),
    status: z.string(),
    conclusion: z.string().nullable(),
    html_url: z.string().nullable(),
  }),
);
type BranchJob = z.infer<typeof jobsSchema>[number];

/** A run that has ended, and its jobs. */
export interface Ended {
  readonly run: BranchRun;
  readonly jobs: readonly BranchJob[];
}

/** The run a command's `--run` names, checked to be a number. */
export function runNumber(value: string): string {
  if (!/^[1-9]\d*$/.test(value)) throw new Stopped("--run takes a run's number.");
  return value;
}

/** The files the worktree has changed since its commit: git's two letters, and each one's path. */
export function changedFiles(git: Git): { state: string; path: string }[] {
  return git(["status", "--porcelain", "-z", "--untracked-files=all", "--no-renames"])
    .split("\0")
    .filter((line) => line !== "")
    .map((entry) => ({ state: entry.slice(0, 2), path: entry.slice(3) }));
}

/** The first few of `paths`, a line each. */
export function listed(paths: readonly string[]): string {
  const more = paths.length > 5 ? [`  and ${paths.length - 5} more`] : [];
  return [...paths.slice(0, 5).map((path) => `  ${path}`), ...more].join("\n");
}

/** The branch checked out. */
export function currentBranch(git: Git): string {
  const branch = git(["branch", "--show-current"]).trim();
  if (branch === "") throw new Stopped("No branch is checked out: GitHub takes a pushed branch.");
  return branch;
}

export const head = (git: Git) => commitSha.parse(git(["rev-parse", "HEAD"]).trim());

/** The commit `branch` is at on GitHub, or undefined when it isn't there. */
export const pushedHead = (git: Git, branch: string) => remoteCommit(git, `refs/heads/${branch}`);

/** The commit checked out, once `branch` is at it on GitHub too. */
export function pushedCommit(git: Git, branch: string): string {
  const commit = head(git);
  const pushed = pushedHead(git, branch);
  if (pushed === commit) return commit;
  throw new Stopped(
    pushed === undefined
      ? `${branch} isn't on GitHub. Push it first: git push -u origin ${branch}`
      : `${branch} is at ${pushed.slice(0, 9)} on GitHub and at ${commit.slice(0, 9)} here. Push it (or pull) first.`,
  );
}

/**
 * Starts ci.yml on `branch` with `inputs`, and gives its run's id, as GitHub's answer has it, once
 * it has said how to pick it up: `again` is the command for that.
 */
export async function start(
  io: Pick<BranchIo, "gh" | "log">,
  branch: string,
  inputs: Readonly<Record<string, string>>,
  again: (id: string) => string,
): Promise<string> {
  const answer = await io.gh.call([
    ...["api", "--method", "POST", `${REPO}/actions/workflows/ci.yml/dispatches`],
    ...["-H", `X-GitHub-Api-Version: ${API_VERSION}`],
    ...["-f", `ref=${branch}`],
    ...Object.entries(inputs).flatMap(([name, value]) => ["-f", `inputs[${name}]=${value}`]),
  ]);
  const id = String(startedSchema.parse(JSON.parse(answer)).workflow_run_id);
  io.log(`Started run ${id}. If this is stopped: ${again(id)}`);
  return id;
}

/**
 * Does `work` on run `id`. Anything it throws but {@link Stopped} (no connection, a file that can't
 * be written) leaves the run as it is, and says how to pick it up.
 */
export async function keepingRun(
  id: string,
  again: (id: string) => string,
  work: () => Promise<void>,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (error instanceof Stopped) throw error;
    throw new Stopped(`${messageOf(error)}\nRun ${id} isn't lost. To bring it back: ${again(id)}`);
  }
}

/** Cancels a run the command started, whose result nobody would use. */
export async function cancel(io: BranchIo, id: string): Promise<void> {
  try {
    await io.gh.call(["api", "--method", "POST", `${REPO}/actions/runs/${id}/cancel`]);
    io.log(`Cancelled run ${id}.`);
  } catch {
    io.log(`Run ${id} couldn't be cancelled: it may have ended.`);
  }
}

export async function readRun(io: Pick<BranchIo, "gh">, id: string): Promise<BranchRun> {
  const jq = "{status, conclusion, head_sha, html_url}";
  return runSchema.parse(
    JSON.parse(await io.gh.call(["api", `${REPO}/actions/runs/${id}`, "--jq", jq])),
  );
}

/** The run's jobs, each by its newest attempt, which is what GitHub gives unless asked for all. */
async function readJobs(io: Pick<BranchIo, "gh">, id: string): Promise<BranchJob[]> {
  const path = `${REPO}/actions/runs/${id}/jobs?per_page=100`;
  const jq = "[.jobs[] | {id, name, status, conclusion, html_url}]";
  return jobsSchema.parse(JSON.parse(await io.gh.call(["api", path, "--jq", jq])));
}

/** The run and its jobs once it has ended, else undefined, saying what `seen` hasn't of each job. */
async function ended(
  io: BranchIo,
  id: string,
  seen: Map<string, string>,
): Promise<Ended | undefined> {
  const jobs = await readJobs(io, id);
  for (const job of jobs) {
    const state = job.conclusion ?? job.status.replaceAll("_", " ");
    // The jobs the run leaves out would only hide the others.
    if (state !== "skipped" && seen.get(job.name) !== state) io.log(`  ${job.name}: ${state}`);
    seen.set(job.name, state);
  }
  // Only once its jobs have ended is the run itself worth asking about: its last job may be yet to
  // come, so the jobs are read again when it has ended.
  if (jobs.some((job) => job.status !== "completed")) return undefined;
  const run = await readRun(io, id);
  return run.status === "completed" ? { run, jobs: await readJobs(io, id) } : undefined;
}

/**
 * Waits for run `id` to end, saying how each job goes. `look` is called between looks, and stops
 * the wait by throwing. `again` is the command that picks the run up.
 */
export async function wait(
  io: BranchIo,
  id: string,
  again: string,
  look: () => Promise<void> = async () => undefined,
): Promise<Ended> {
  const until = io.now() + WAIT_MS;
  const seen = new Map<string, string>();
  for (;;) {
    try {
      const done = await ended(io, id, seen);
      if (done !== undefined) return done;
    } catch (error) {
      // The run goes on without a connection, so it's asked again at the next look.
      if (!retryable(error)) throw error;
      io.log("  GitHub can't be reached just now: asking again in a minute.");
    }
    await look();
    if (io.now() >= until) {
      throw new Stopped(
        `Run ${id} hasn't ended after ${WAIT_MS / 60_000} minutes. It goes on without this; to bring it back: ${again}`,
      );
    }
    await io.pause(POLL_MS);
  }
}

/**
 * Each job that failed, and the tests its log names: by `tests` from the log's lines when it finds
 * any, else as Playwright and Vitest list them. `lastJob` fails because another did, so it's named
 * only when alone.
 */
export async function failures(
  io: Pick<BranchIo, "gh">,
  { run, jobs }: Ended,
  lastJob: string,
  tests: (lines: readonly string[]) => string[] = () => [],
): Promise<string[]> {
  const failed = jobs.filter((job) => !["success", "skipped"].includes(job.conclusion ?? ""));
  const others = failed.filter((job) => job.name !== lastJob);
  const lines: string[] = [];
  for (const job of others.length > 0 ? others : failed) {
    lines.push(`${job.name}: ${job.conclusion ?? job.status}  ${job.html_url ?? run.html_url}`);
    const log = (await readLog(io.gh, String(job.id))) ?? "";
    const own = tests(log.split("\n").map(logLineText));
    const named = own.length > 0 ? own : failedTests(log);
    lines.push(...named.slice(0, MAX_TESTS).map((test) => `  ${test}`));
    if (named.length > MAX_TESTS) lines.push(`  and ${named.length - MAX_TESTS} more`);
    if (named.length === 0) lines.push("  Its log names no failed test: read it for the cause.");
  }
  return lines;
}
