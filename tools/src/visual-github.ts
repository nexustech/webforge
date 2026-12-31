// Redraws the story screenshots and the templates' thumbnails on GitHub (#2951), for a change that
// affects many of them: `pnpm visual:docker --update` holds the shared computer for up to an hour
// and a half, and GitHub draws the same stories in the same container in four shards. This starts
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
  type BranchIo,
  cancel,
  changedFiles,
  currentBranch,
  type Ended,
  failures,
  head,
  listed,
  pushedCommit,
  pushedHead,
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
import { z } from "zod";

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

/** What {@link redraw} works with: the real ones, or a test's. */
export interface Io extends BranchIo {
  /** The checkout the screenshots go into. */
  readonly root: string;
}

/** The command that picks run `id` up. */
const again = (id: string) => `pnpm visual:github --run ${id}`;

/** Reads the command line: the run to pick up, if one is given. */
export function parseArgs(argv: readonly string[]): { readonly run?: string } {
  const { values } = parseNodeArgs({ args: [...argv], options: { run: { type: "string" } } });
  return values.run === undefined ? {} : { run: runNumber(values.run) };
}

/** What the worktree has that isn't committed: screenshots written, ones deleted, other files. */
function uncommitted(io: Pick<Io, "git">): {
  written: string[];
  deleted: string[];
  others: string[];
} {
  const written: string[] = [];
  const deleted: string[] = [];
  const others: string[] = [];
  for (const { state, path } of changedFiles(io.git)) {
    if (!SCREENSHOT.test(path)) others.push(path);
    else (state.includes("D") ? deleted : written).push(path);
  }
  return { written, deleted, others };
}

/** The branch checked out and its commit, once nothing is missing from what GitHub would draw. */
function branchToDraw(io: Io, pickingUp: boolean): { branch: string; commit: string } {
  const branch = currentBranch(io.git);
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
  return { branch, commit: pushedCommit(io.git, branch) };
}

/** Whether `branch` has moved on from `commit`, here or on GitHub, in words. */
function movedOn(io: Io, branch: string, commit: string): string | undefined {
  if (head(io.git) !== commit) return `The checkout has moved on from ${commit.slice(0, 9)}.`;
  if (pushedHead(io.git, branch) === commit) return undefined;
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

/** Why a run that didn't pass failed: each job, and the tests its log names. */
async function failure(io: Io, id: string, done: Ended): Promise<string> {
  if (done.run.conclusion === "cancelled") {
    return `Run ${id} was cancelled, perhaps by a newer redraw of the branch. Nothing was written.\n${done.run.html_url}`;
  }
  return [
    "The redraw isn't finished, so nothing was written. These failed:",
    ...(await failures(io, done, LAST_JOB)),
    "",
    "If the change is at fault, fix it, push, and run this again.",
    "If it isn't, a story that passes on a re-run is a bug: file it first (the ci-failure skill).",
    "Then draw only what failed again:",
    `  gh run rerun ${id} --failed`,
    `  ${again(id)}`,
  ].join("\n");
}

/** Waits for run `id` of `commit` to end, unless it draws another, or the branch moves on. */
async function waitForDrawing(
  io: Io,
  id: string,
  on: { readonly branch: string; readonly commit: string; readonly started: boolean },
): Promise<Ended> {
  const drawn = await readRun(io, id);
  if (drawn.head_sha !== on.commit) {
    if (on.started) await cancel(io, id);
    throw new Stopped(
      `Run ${id} draws ${drawn.head_sha.slice(0, 9)}, not ${on.commit.slice(0, 9)}, which is checked out. Nothing was written.`,
    );
  }
  io.log(`Drawing ${on.commit.slice(0, 9)} on GitHub: ${drawn.html_url}`);
  return await wait(io, id, again(id), async () => {
    const moved = movedOnSoFar(io, on.branch, on.commit);
    if (moved === undefined) return;
    if (on.started) await cancel(io, id);
    throw new Stopped(`${moved} Nothing was written: run this again for the new commit.`);
  });
}

/** The numbers of the run's shards, once each has passed. */
function shardsOf(id: string, jobs: Ended["jobs"]): number[] {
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
  const id = options.run ?? (await start(io, branch, { only: "screenshots" }));
  if (started) {
    io.log(`Started run ${id}. If this is stopped: ${again(id)}`);
  }
  try {
    await finish(io, id, { branch, commit, started });
  } catch (error) {
    if (error instanceof Stopped) throw error;
    // Anything else (no connection, a file that can't be written) leaves the run as it is.
    throw new Stopped(`${messageOf(error)}\nRun ${id} isn't lost. To bring it back: ${again(id)}`);
  }
}

/** Waits for run `id` and brings its files in. */
async function finish(
  io: Io,
  id: string,
  on: { readonly branch: string; readonly commit: string; readonly started: boolean },
): Promise<void> {
  const { branch, commit } = on;
  const done = await waitForDrawing(io, id, on);
  const { run, jobs } = done;
  // A cancelled run may have ended before its last job.
  if (run.conclusion !== "cancelled" && !jobs.some((job) => job.name === LAST_JOB)) {
    throw new Stopped(`Run ${id} isn't a redraw of the screenshots (only=screenshots).`);
  }
  if (run.conclusion !== "success") throw new Stopped(await failure(io, id, done));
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
