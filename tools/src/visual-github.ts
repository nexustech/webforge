// Redraws the story screenshots and the templates' thumbnails on GitHub (#2951), for a change that
// affects many of them: `pnpm visual:docker --update` holds the shared computer for up to an hour
// and a half, and GitHub draws the same stories in the same container in three shards. This starts
// ci.yml with `only=screenshots` for the pushed branch, waits, and puts the files that changed into
// the worktree, to look at and commit. A few stories are quicker here, with `visual:docker`'s
// `--grep`. It never claims the computer.
//
// Usage (the "visual:github" script in the root package.json):
//   pnpm visual:github               redraw the branch checked out, which must be pushed
//   pnpm visual:github --run <id>    wait for a redraw already started, and bring it back
//
// GitHub draws the pushed commit, so it stops when something isn't in it: a change outside the
// screenshots, or a screenshot's deletion. It stops too when the branch moves on while it waits.
// It writes nothing unless every shard passed and every file is a PNG in one of the two places
// screenshots are kept (SCREENSHOT). As with `visual:docker --update`, a screenshot that changed
// within the tolerance isn't rewritten, and a story that's gone leaves its old screenshot behind.
//
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
//
// This file has no relative imports so Node can run it directly with type stripping.

import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs as parseNodeArgs } from "node:util";
import {
  BUDGET,
  type Counted,
  counted,
  failedTests,
  readLog,
  retryable,
} from "@webforge/tools/lib/ci-runs";
import { commitSha, ghAsync } from "@webforge/tools/lib/gh";
import { type Git, git, remoteCommit } from "@webforge/tools/lib/git";
import { messageOf } from "@webforge/tools/lib/run";
import { z } from "zod";

const REPO = "repos/{owner}/{repo}";

/** The last job of a redraw, as ci.yml names it: no other run of ci.yml has it. */
export const LAST_JOB = "Screenshots drawn";

/** What each shard uploads: `<ARTIFACT>-<shard>`, holding the files and {@link LIST}. */
export const ARTIFACT = "redrawn-screenshots";

/** The files a shard redrew, a path a line. It's there when there are none. */
export const LIST = "changed.txt";

/** The files a redraw may write, by their path in the repository, and no others. */
export const SCREENSHOT =
  /^(?:e2e\/visual\/__screenshots__\/[A-Za-z0-9][\w.-]*\.png|packages\/templates\/templates\/[A-Za-z0-9][\w-]*\/thumbnail\.png)$/;

const PNG = Buffer.from("89504e470d0a1a0a", "hex");

/** A Storybook job's name, as ci.yml gives it: its shard, and how many there are. */
const SHARD_JOB = /^Storybook \(axe and screenshots, (\d+)\/(\d+)\)$/;

/**
 * The API version the run is started with: from this one on, GitHub answers with the run's id,
 * which older versions give only when asked (`return_run_details`, gone in this one).
 */
export const API_VERSION = "2026-03-10";

/** How often it asks how the jobs go: a call of the 5,000 an hour that every session shares. */
const POLL_MS = 60_000;

/** How long it waits: a queue as long as the worst seen (26 minutes) and a shard's limit (30). */
const WAIT_MS = 90 * 60_000;

/** The most failed tests listed for a job. */
const MAX_TESTS = 20;

/** Why it stopped, in words for whoever ran it. */
class Stopped extends Error {}

const startedSchema = z.object({ workflow_run_id: z.number().int().positive() });

const runSchema = z.object({
  status: z.string(),
  conclusion: z.string().nullable(),
  head_sha: commitSha,
  html_url: z.url(),
});
type Run = z.infer<typeof runSchema>;

const jobsSchema = z.array(
  z.object({
    id: z.number(),
    name: z.string(),
    status: z.string(),
    conclusion: z.string().nullable(),
    html_url: z.string().nullable(),
  }),
);
type Job = z.infer<typeof jobsSchema>[number];

/** What {@link redraw} works with: the real ones, or a test's. */
export interface Io {
  readonly git: Git;
  readonly gh: Counted;
  /** The checkout the screenshots go into. */
  readonly root: string;
  readonly log: (line: string) => void;
  readonly pause: (ms: number) => Promise<unknown>;
  readonly now: () => number;
}

/** Reads the command line: the run to pick up, if one is given. */
export function parseArgs(argv: readonly string[]): { readonly run?: string } {
  const { values } = parseNodeArgs({ args: [...argv], options: { run: { type: "string" } } });
  if (values.run === undefined) return {};
  if (!/^[1-9]\d*$/.test(values.run)) throw new Stopped("--run takes a run's number.");
  return { run: values.run };
}

/** What the worktree has that isn't committed: screenshots written, ones deleted, other files. */
function uncommitted(io: Pick<Io, "git">): {
  written: string[];
  deleted: string[];
  others: string[];
} {
  const status = io.git(["status", "--porcelain", "-z", "--untracked-files=all", "--no-renames"]);
  const written: string[] = [];
  const deleted: string[] = [];
  const others: string[] = [];
  for (const entry of status.split("\0").filter((line) => line !== "")) {
    const path = entry.slice(3);
    if (!SCREENSHOT.test(path)) others.push(path);
    else (entry.slice(0, 2).includes("D") ? deleted : written).push(path);
  }
  return { written, deleted, others };
}

/** The first few of `paths`, a line each. */
function listed(paths: readonly string[]): string {
  const more = paths.length > 5 ? [`  and ${paths.length - 5} more`] : [];
  return [...paths.slice(0, 5).map((path) => `  ${path}`), ...more].join("\n");
}

const head = (io: Pick<Io, "git">) => commitSha.parse(io.git(["rev-parse", "HEAD"]).trim());

/** The commit `branch` is at on GitHub, or undefined when it isn't there. */
const pushedHead = (io: Pick<Io, "git">, branch: string) =>
  remoteCommit(io.git, `refs/heads/${branch}`);

/** The branch checked out and its commit, once nothing is missing from what GitHub would draw. */
function branchToDraw(io: Io, pickingUp: boolean): { branch: string; commit: string } {
  const branch = io.git(["branch", "--show-current"]).trim();
  if (branch === "") throw new Stopped("No branch is checked out: GitHub draws a pushed branch.");
  const { others, deleted } = uncommitted(io);
  // A run picked up drew what was committed then, whatever has been edited since.
  if (others.length > 0 && !pickingUp) {
    throw new Stopped(
      `These changes aren't committed, so GitHub wouldn't draw them. Commit and push them first:\n${listed(others)}`,
    );
  }
  if (deleted.length > 0) {
    throw new Stopped(
      `These screenshots' deletion isn't committed, so GitHub would still have them. Commit and push it, or put them back:\n${listed(deleted)}`,
    );
  }
  const commit = head(io);
  const pushed = pushedHead(io, branch);
  if (pushed !== commit) {
    throw new Stopped(
      pushed === undefined
        ? `${branch} isn't on GitHub. Push it first: git push -u origin ${branch}`
        : `${branch} is at ${pushed.slice(0, 9)} on GitHub and at ${commit.slice(0, 9)} here. Push it (or pull) first.`,
    );
  }
  return { branch, commit };
}

/** Whether `branch` has moved on from `commit`, here or on GitHub, in words. */
function movedOn(io: Io, branch: string, commit: string): string | undefined {
  if (head(io) !== commit) return `The checkout has moved on from ${commit.slice(0, 9)}.`;
  if (pushedHead(io, branch) === commit) return undefined;
  return `${branch} has moved on from ${commit.slice(0, 9)} on GitHub.`;
}

/** {@link movedOn} while waiting: a dropped connection isn't an answer, and it's asked again. */
function movedOnSoFar(io: Io, branch: string, commit: string): string | undefined {
  try {
    return movedOn(io, branch, commit);
  } catch {
    return undefined;
  }
}

async function readRun(io: Io, id: string): Promise<Run> {
  const jq = "{status, conclusion, head_sha, html_url}";
  return runSchema.parse(
    JSON.parse(await io.gh.call(["api", `${REPO}/actions/runs/${id}`, "--jq", jq])),
  );
}

/** The run's jobs, each by its newest attempt, which is what GitHub gives unless asked for all. */
async function readJobs(io: Io, id: string): Promise<Job[]> {
  const path = `${REPO}/actions/runs/${id}/jobs?per_page=100`;
  const jq = "[.jobs[] | {id, name, status, conclusion, html_url}]";
  return jobsSchema.parse(JSON.parse(await io.gh.call(["api", path, "--jq", jq])));
}

/** Starts a redraw of `branch`, and gives its run's id, as GitHub's answer has it. */
async function start(io: Io, branch: string): Promise<string> {
  const answer = await io.gh.call([
    ...["api", "--method", "POST", `${REPO}/actions/workflows/ci.yml/dispatches`],
    ...["-H", `X-GitHub-Api-Version: ${API_VERSION}`],
    ...["-f", `ref=${branch}`, "-f", "inputs[only]=screenshots"],
  ]);
  return String(startedSchema.parse(JSON.parse(answer)).workflow_run_id);
}

/** Cancels the run this started: nobody would use what it draws. */
async function cancel(io: Io, id: string): Promise<void> {
  try {
    await io.gh.call(["api", "--method", "POST", `${REPO}/actions/runs/${id}/cancel`]);
    io.log(`Cancelled run ${id}.`);
  } catch {
    io.log(`Run ${id} couldn't be cancelled: it may have ended.`);
  }
}

/** Why a run that didn't pass failed: each job, and the tests its log names. */
async function failure(io: Io, id: string, run: Run, jobs: readonly Job[]): Promise<string> {
  if (run.conclusion === "cancelled") {
    return `Run ${id} was cancelled, perhaps by a newer redraw of the branch. Nothing was written.\n${run.html_url}`;
  }
  const failed = jobs.filter((job) => !["success", "skipped"].includes(job.conclusion ?? ""));
  // The last job fails because another did, so it's named only when alone.
  const others = failed.filter((job) => job.name !== LAST_JOB);
  const lines: string[] = [];
  for (const job of others.length > 0 ? others : failed) {
    lines.push(`${job.name}: ${job.conclusion ?? job.status}  ${job.html_url ?? run.html_url}`);
    const tests = failedTests((await readLog(io.gh, String(job.id))) ?? "");
    lines.push(...tests.slice(0, MAX_TESTS).map((test) => `  ${test}`));
    if (tests.length > MAX_TESTS) lines.push(`  and ${tests.length - MAX_TESTS} more`);
    if (tests.length === 0) lines.push("  Its log names no failed test: read it for the cause.");
  }
  return [
    "The redraw isn't finished, so nothing was written. These failed:",
    ...lines,
    "",
    "If the change is at fault, fix it, push, and run this again.",
    "If it isn't, a story that passes on a re-run is a bug: file it first (the ci-failure skill).",
    "Then draw only what failed again:",
    `  gh run rerun ${id} --failed`,
    `  pnpm visual:github --run ${id}`,
  ].join("\n");
}

/** The run and its jobs once it has ended, else undefined, saying what `seen` hasn't of each job. */
async function ended(
  io: Io,
  id: string,
  seen: Map<string, string>,
): Promise<{ run: Run; jobs: Job[] } | undefined> {
  const jobs = await readJobs(io, id);
  for (const job of jobs) {
    const state = job.conclusion ?? job.status.replaceAll("_", " ");
    // The jobs a redraw leaves out would only hide the shards.
    if (state !== "skipped" && seen.get(job.name) !== state) io.log(`  ${job.name}: ${state}`);
    seen.set(job.name, state);
  }
  // Only once its jobs have ended is the run itself worth asking about: its last job may be yet to
  // come, so the jobs are read again when it has ended.
  if (jobs.some((job) => job.status !== "completed")) return undefined;
  const run = await readRun(io, id);
  return run.status === "completed" ? { run, jobs: await readJobs(io, id) } : undefined;
}

/** Waits for run `id` of `commit` to end, saying how each job goes. */
async function wait(
  io: Io,
  id: string,
  on: { branch: string; commit: string; started: boolean },
): Promise<{ run: Run; jobs: Job[] }> {
  const until = io.now() + WAIT_MS;
  const drawn = await readRun(io, id);
  if (drawn.head_sha !== on.commit) {
    if (on.started) await cancel(io, id);
    throw new Stopped(
      `Run ${id} draws ${drawn.head_sha.slice(0, 9)}, not ${on.commit.slice(0, 9)}, which is checked out. Nothing was written.`,
    );
  }
  io.log(`Drawing ${on.commit.slice(0, 9)} on GitHub: ${drawn.html_url}`);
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
    const moved = movedOnSoFar(io, on.branch, on.commit);
    if (moved !== undefined) {
      if (on.started) await cancel(io, id);
      throw new Stopped(`${moved} Nothing was written: run this again for the new commit.`);
    }
    if (io.now() >= until) {
      throw new Stopped(
        `Run ${id} hasn't ended after ${WAIT_MS / 60_000} minutes. It goes on without this; to bring it back: pnpm visual:github --run ${id}`,
      );
    }
    await io.pause(POLL_MS);
  }
}

/** The numbers of the run's shards, once each has passed. */
function shardsOf(id: string, jobs: readonly Job[]): number[] {
  const passed = jobs
    .filter((job) => job.conclusion === "success")
    .map((job) => SHARD_JOB.exec(job.name))
    .filter((found) => found !== null);
  if (passed.length === 0 || passed.length !== Number(passed[0]?.[2])) {
    throw new Stopped(`Run ${id} passed without every Storybook shard. Nothing was written.`);
  }
  return passed.map(([, shard]) => Number(shard));
}

/** Every file under `folder`, by its path from it, slashes forward; a link or the like stops it. */
function filesUnder(folder: string, under = ""): string[] {
  return readdirSync(join(folder, under), { withFileTypes: true }).flatMap((entry) => {
    const path = under === "" ? entry.name : `${under}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(folder, path);
    if (!entry.isFile()) throw new Stopped(`${path} in the download isn't a plain file.`);
    return [path];
  });
}

/**
 * The screenshots in a shard's artifact, unpacked in `folder`, by their path in the repository.
 * Anything else in it, anything missing from it and anything that isn't a PNG stops it.
 */
export function checkedFiles(folder: string): string[] {
  if (!existsSync(join(folder, LIST))) throw new Stopped(`The download has no ${LIST}.`);
  const said = readFileSync(join(folder, LIST), "utf8")
    .split("\n")
    .filter((line) => line !== "");
  const files = filesUnder(folder).filter((path) => path !== LIST);
  const stray = files.find((path) => !SCREENSHOT.test(path));
  if (stray !== undefined) throw new Stopped(`${stray} in the download isn't a screenshot.`);
  const odd = [...new Set([...said, ...files])].find(
    (path) => !said.includes(path) || !files.includes(path),
  );
  if (odd !== undefined) throw new Stopped(`The download and its ${LIST} differ on ${odd}.`);
  for (const path of files) {
    if (!readFileSync(join(folder, path)).subarray(0, PNG.length).equals(PNG)) {
      throw new Stopped(`${path} in the download isn't a PNG.`);
    }
  }
  return files;
}

/** Whether `path`, or a folder it's in, is a link in the checkout at `root`: it could lead out. */
function throughLink(root: string, path: string): boolean {
  const parts = path.split("/");
  return parts.some((_, at) => {
    const part = join(root, ...parts.slice(0, at + 1));
    return lstatSync(part, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
  });
}

/**
 * Copies the screenshots of the artifacts unpacked in `folders` into `root`: none unless all are
 * sound. The copying itself can stop part-way (a file another program holds open, Ctrl+C), and
 * picking the run up again (`--run`) copies them all.
 */
export function bringIn(
  root: string,
  folders: readonly string[],
): { added: string[]; changed: string[] } {
  // Every file of every shard is checked before the first is written.
  const files = folders.flatMap((folder) =>
    checkedFiles(folder).map((path) => ({ path, from: join(folder, path) })),
  );
  const link = files.find(({ path }) => throughLink(root, path));
  if (link !== undefined) throw new Stopped(`${link.path} is behind a link in the checkout.`);
  const added: string[] = [];
  const changed: string[] = [];
  for (const { path, from } of files) {
    const to = join(root, path);
    (existsSync(to) ? changed : added).push(path);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  return { added, changed };
}

/** Says so when a ready pull request's CI would start again for the pushes a redraw needs. */
async function warnIfReady(io: Io, branch: string): Promise<void> {
  const pulls = z
    .array(z.object({ number: z.number(), isDraft: z.boolean() }))
    .parse(
      JSON.parse(
        await io.gh.call([
          ...["pr", "list", "--head", branch, "--state", "open"],
          ...["--json", "number,isDraft"],
        ]),
      ),
    );
  const ready = pulls.find((pull) => !pull.isDraft);
  if (ready !== undefined) {
    io.log(
      `Pull request ${ready.number} is ready, so pushing the redrawn screenshots starts its whole CI again. Next time, redraw while it's a draft.`,
    );
  }
}

/** Redraws the branch checked out, or picks up `options.run`, and brings the files in. */
export async function redraw(io: Io, options: { readonly run?: string }): Promise<void> {
  const started = options.run === undefined;
  const { branch, commit } = branchToDraw(io, !started);
  await warnIfReady(io, branch);
  const id = options.run ?? (await start(io, branch));
  if (started) {
    io.log(`Started run ${id}. If this is stopped: pnpm visual:github --run ${id}`);
  }
  try {
    await finish(io, id, { branch, commit, started });
  } catch (error) {
    if (error instanceof Stopped) throw error;
    // Anything else (no connection, a file that can't be written) leaves the run as it is.
    throw new Stopped(
      `${messageOf(error)}\nRun ${id} isn't lost. To bring it back: pnpm visual:github --run ${id}`,
    );
  }
}

/** Waits for run `id` and brings its files in. */
async function finish(
  io: Io,
  id: string,
  on: { readonly branch: string; readonly commit: string; readonly started: boolean },
): Promise<void> {
  const { branch, commit } = on;
  const { run, jobs } = await wait(io, id, on);
  // A cancelled run may have ended before its last job.
  if (run.conclusion !== "cancelled" && !jobs.some((job) => job.name === LAST_JOB)) {
    throw new Stopped(`Run ${id} isn't a redraw of the screenshots (only=screenshots).`);
  }
  if (run.conclusion !== "success") throw new Stopped(await failure(io, id, run, jobs));
  const names = shardsOf(id, jobs).map((shard) => `${ARTIFACT}-${shard}`);

  const folder = mkdtempSync(join(tmpdir(), "webforge-redraw-"));
  try {
    // A folder each: `gh` unpacks a single artifact straight into the folder it's given.
    for (const name of names) {
      await io.gh.call(["run", "download", id, "--name", name, "--dir", join(folder, name)]);
    }
    const moved = movedOn(io, branch, commit);
    if (moved !== undefined) throw new Stopped(`${moved} Nothing was written.`);
    const { added, changed } = bringIn(
      io.root,
      names.map((name) => join(folder, name)),
    );
    io.log(
      added.length + changed.length === 0
        ? "Every screenshot GitHub drew matches the one committed."
        : `Done: ${changed.length} changed and ${added.length} new. Look at them (git status, git diff), then commit them.`,
    );
    const { written, others } = uncommitted(io);
    if (others.length > 0) {
      io.log(`GitHub drew ${commit.slice(0, 9)}, without the changes made here since.`);
    }
    // Left from an earlier redraw, say, of a change since taken back: only what differs from the
    // commit comes back, so nothing has replaced them.
    const brought = new Set([...added, ...changed]);
    const stale = written.filter((path) => !brought.has(path));
    if (stale.length > 0) {
      io.log(
        `These uncommitted screenshots aren't what GitHub drew, so don't commit them. Put back the committed ones (git restore), and delete any that's new:\n${listed(stale)}`,
      );
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const gh = counted(ghAsync, BUDGET.calls, "pick the run up with --run");
    const root = resolve(import.meta.dirname, "../..");
    await redraw(
      { git, gh, root, log: (line) => console.log(line), pause: sleep, now: Date.now },
      options,
    );
  } catch (error) {
    console.error(error instanceof Stopped ? error.message : `visual:github: ${messageOf(error)}`);
    process.exitCode = 1;
  }
}
