// Whether a pull request's CI run is the merge queue's own update, which needs Linux only (#2910).
//
// The queue (`merge-queue.ts`) merges `main` into a reviewed pull request that has fallen behind,
// and CI runs again on the result. When the pull request was green before, Windows included, and
// the update adds nothing but `main`, that run leaves Windows out ("light"). `main`'s nightly run
// covers every system. ci.yml's `changes` job asks this, and acts on the answer only while the
// repository variable QUEUE_LINUX_ONLY is `true`.
//
// A light run needs all of these. Anything else, a call that fails included, is the full run:
// 1. The push's sender is GitHub Actions' bot, as the queue's is. GitHub says who sent it, not the
//    branch: a merge of `main` by hand, or by the "Update branch" button, has a person as sender.
// 2. It isn't the release pull request, which always runs in full (docs/releasing.md), and it
//    doesn't change ci.yml or this file.
// 3. The new head has two parents: the head before, and a commit on `main`.
// 4. It adds only `main`: the merge, made again here, gives the same tree.
// 5. The head before had a green full run: its latest pull-request run succeeded, and that run's
//    {@link WINDOWS_JOB} succeeded. Every full run with code in it has that job, and a light one
//    skips it, so a light run never vouches for another.
// 6. When the head before was itself one of the queue's updates (its run's actor is the bot, and 3
//    and 4 hold for it), its first parent is asked instead, up to {@link MAX_UPDATES} back: unless
//    that run didn't succeed and had a job that failed, or one on Windows, however it ended.
//
// Usage:
//   node tools/src/queue-run.ts            in ci.yml: reads HEAD, BEFORE, PR, SENDER and HEAD_REF,
//                                          and writes `light` and `why` to GITHUB_OUTPUT
//   node tools/src/queue-run.ts --replay <commit>
//                                          what it says of a past update, for trying it on real ones
// It runs GitHub's CLI (`gh`) with access to the repository `GH_REPO` names (owner/name). It makes the merge in a repository of its own, in the temporary folder, from the three commits
// it needs: never in the checkout, whose history a shallow fetch would cut.
//
// It uses Node's own modules only, so ci.yml installs nothing before it: every other job waits for
// `changes`. So what GitHub gives is checked with patterns here, not zod.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Gh } from "@webforge/tools/lib/gh";

/** GitHub Actions' own account: the sender of the queue's updates, and the actor of their runs. */
export const BOT = "github-actions[bot]";

/** The job a full run with code in it always has, and a light run skips. */
export const WINDOWS_JOB = "Packaged app (windows-latest)";

/** How many of the queue's updates in a row it looks back through. */
export const MAX_UPDATES = 10;

/** What decides, so a pull request that changes it runs in full. */
export const DECIDES: readonly string[] = [".github/workflows/ci.yml", "tools/src/queue-run.ts"];

const RELEASE_BRANCH = /^release-please--/;
const SHA = /^[0-9a-f]{40}$/;
const REPO = "repos/{owner}/{repo}";

/** The push a pull request's run is for, as GitHub's event gives it. */
export interface Push {
  readonly sender: string;
  readonly headRef: string;
  readonly pr: string;
  readonly before: string;
  readonly head: string;
}

/** What the decision asks: GitHub, and git for the merge. */
export interface Io {
  readonly gh: Gh;
  /** The tree that merging `theirs` into `ours` gives; throws on a conflict. */
  readonly mergeTree: (base: string, ours: string, theirs: string) => string;
}

/** The answer, and why: for a light run, the head and the run it rests on. */
export interface Decision {
  readonly light: boolean;
  readonly why: string;
}

/** Why a run is a full one. */
class Full extends Error {}

/** `value` when it's a commit's full SHA. */
function sha(value: string | undefined, what: string): string {
  if (value === undefined || !SHA.test(value)) throw new Full(`GitHub gave no ${what}`);
  return value;
}

/** What GitHub's API gives for `path`, through the filter `jq`. */
const api = (gh: Gh, path: string, jq: string, ...more: readonly string[]) =>
  gh(["api", `${REPO}/${path}`, "--jq", jq, ...more]).trim();

const short = (commit: string) => commit.slice(0, 9);

/**
 * `head`'s first parent, when `head` is a merge of a commit on `main` into it that adds nothing
 * else. Throws {@link Full} when it isn't.
 */
function updatedFrom(head: string, { gh, mergeTree }: Io): string {
  const commit = api(gh, `commits/${head}`, "[.commit.tree.sha, .parents[].sha] | @tsv").split(
    "\t",
  );
  if (commit.length !== 3) throw new Full(`${short(head)} isn't a merge of two commits`);
  const tree = sha(commit[0], "tree");
  const ours = sha(commit[1], "first parent");
  const theirs = sha(commit[2], "second parent");
  // "behind" or "identical": every commit of it is on `main`.
  const place = api(gh, `compare/main...${theirs}`, ".status");
  if (place !== "behind" && place !== "identical") {
    throw new Full(`${short(head)} merges in ${short(theirs)}, which isn't on main`);
  }
  const base = sha(api(gh, `compare/${ours}...${theirs}`, ".merge_base_commit.sha"), "merge base");
  if (mergeTree(base, ours, theirs) !== tree) {
    throw new Full(`${short(head)} holds more than a merge of main`);
  }
  return ours;
}

/** A commit's latest pull-request run of ci.yml. A run held for approval isn't listed. */
interface Run {
  readonly id: string;
  /** Its conclusion, or its status while it has none. */
  readonly state: string;
  readonly actor: string;
}

/** `commit`'s {@link Run}, if it has one. */
function latestRun(commit: string, gh: Gh): Run | undefined {
  const [id, state, actor] = api(
    gh,
    `actions/workflows/ci.yml/runs?head_sha=${commit}&event=pull_request&per_page=100`,
    ".workflow_runs | sort_by(.created_at) | last | select(. != null) | [.id, (.conclusion // .status), .actor.login] | @tsv",
  ).split("\t");
  return id === undefined || id === "" || state === undefined || actor === undefined
    ? undefined
    : { id, state, actor };
}

/** A job of a run. */
interface Job {
  readonly name: string;
  /** Its conclusion, or nothing while it has none. */
  readonly ended: string;
  /** The runner it asked for (`windows-latest`), or nothing when it never got as far. */
  readonly on: string;
  readonly steps: string;
}

/** Run `id`'s jobs: each one's latest attempt, or `all` of them. */
function jobsOf(id: string, gh: Gh, filter: "latest" | "all"): Job[] {
  const jobs = api(
    gh,
    `actions/runs/${id}/jobs?per_page=100&filter=${filter}`,
    '.jobs[] | [.name, .conclusion, (.labels | join(",")), (.steps | length)] | @tsv',
    "--paginate",
  );
  return jobs.split("\n").map((line) => {
    const [name = "", ended = "", on = "", steps = ""] = line.trimEnd().split("\t");
    return { name, ended, on, steps };
  });
}

/** Whether run `id`'s {@link WINDOWS_JOB} ran and passed: skipped isn't passed. */
const ranWindows = (id: string, gh: Gh): boolean =>
  jobsOf(id, gh, "latest").some((job) => job.name === WINDOWS_JOB && job.ended === "success");

/** The conclusions of a run, or a job, that found something wrong. */
const FAILED = new Set(["failure", "timed_out", "startup_failure"]);

/**
 * Whether `job` never started: skipped, or cancelled before GitHub worked out its runner, as
 * "Coverage" is in most cancelled runs.
 */
const neverStarted = ({ ended, on, steps }: Job): boolean =>
  ended === "skipped" || (ended === "cancelled" && on === "" && steps === "0");

/**
 * Why run `id`, which didn't succeed, can't be stepped past: a job that failed in any attempt, or
 * one that may have run on Windows, however it ended, as GitHub ends a job past its time limit
 * `cancelled`, like one a new push stopped. It goes by the runner, not the name: a job not known to
 * be Linux's counts. "CI passed" doesn't: it fails in every cancelled run, as the jobs it waits for
 * were cancelled.
 */
function unsettled(id: string, gh: Gh): string | undefined {
  for (const job of jobsOf(id, gh, "all")) {
    if (job.name === "CI passed" || neverStarted(job)) continue;
    if (FAILED.has(job.ended)) return `${job.name} failed`;
    if (!job.on.startsWith("ubuntu-")) {
      return `${job.name || "a job"} (${job.on || "system unknown"}) ended ${job.ended || "unfinished"}`;
    }
  }
  return undefined;
}

/** Whether `push`'s run can be light (see the file's header). It never throws. */
export function decide(push: Push, io: Io): Decision {
  try {
    if (push.sender !== BOT) throw new Full(`${push.sender} pushed it, not the merge queue`);
    if (RELEASE_BRANCH.test(push.headRef)) throw new Full("it's the release pull request");
    if (!/^\d+$/.test(push.pr)) throw new Full("GitHub gave no pull request number");
    const head = sha(push.head, "new head");
    const before = sha(push.before, "head before the update");
    const files = api(
      io.gh,
      `pulls/${push.pr}/files?per_page=100`,
      ".[] | .filename, (.previous_filename // empty)",
      "--paginate",
    ).split("\n");
    const own = files.find((file) => DECIDES.includes(file.trim()));
    if (own !== undefined) throw new Full(`it changes ${own.trim()}, which decides this`);
    if (updatedFrom(head, io) !== before) {
      throw new Full(`${short(head)} isn't a merge into the head before it, ${short(before)}`);
    }
    let at = before;
    for (let updates = 0; updates <= MAX_UPDATES; updates++) {
      const run = latestRun(at, io.gh);
      if (run === undefined) throw new Full(`${short(at)} has no CI run`);
      if (run.state === "success" && ranWindows(run.id, io.gh)) {
        const why = `it adds only main to ${short(at)}, whose full run ${run.id} passed, Windows included`;
        return { light: true, why };
      }
      if (FAILED.has(run.state)) throw new Full(`${short(at)}'s run ${run.id} ended ${run.state}`);
      if (run.actor !== BOT) {
        throw new Full(`${short(at)}'s own run ${run.id} isn't a full pass (${run.state})`);
      }
      const why = run.state === "success" ? undefined : unsettled(run.id, io.gh);
      if (why !== undefined) {
        throw new Full(`in ${short(at)}'s run ${run.id} (${run.state}), ${why}`);
      }
      at = updatedFrom(at, io);
    }
    throw new Full(`no full pass in the last ${MAX_UPDATES} updates`);
  } catch (error) {
    const why =
      error instanceof Full
        ? error.message
        : `it couldn't be checked: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}`;
    return { light: false, why };
  }
}

/** Runs `command`, giving what it printed; throws when it fails or takes over a minute. */
function run(command: string, args: readonly string[]): string {
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    timeout: 60_000,
  });
}

/** {@link Io}'s `mergeTree`, in a repository of its own that holds the three commits alone. */
function mergeTreeIn(folder: string, url: string): Io["mergeTree"] {
  const git = (...args: string[]) => run("git", ["-C", folder, ...args]);
  git("init", "--quiet", "--bare");
  git("remote", "add", "origin", url);
  return (base, ours, theirs) => {
    // File contents come only when the merge needs them.
    git(
      ...["fetch", "--quiet", "--no-tags", "--depth=1", "--filter=blob:none", "origin"],
      ...[base, ours, theirs],
    );
    const merged = git("merge-tree", "--write-tree", `--merge-base=${base}`, ours, theirs);
    return merged.split("\n", 1)[0]?.trim() ?? "";
  };
}

/** A past update as the push it was: `commit`, its first parent and its pull request. */
function replayed(commit: string, gh: Gh): Push {
  const pull = api(gh, `commits/${commit}/pulls`, ".[0] | [.number, .head.ref] | @tsv");
  const [pr = "", headRef = ""] = pull.split("\t");
  const before = api(gh, `commits/${commit}`, ".parents[0].sha");
  return { sender: latestRun(commit, gh)?.actor ?? "", headRef, pr, before, head: commit };
}

if (import.meta.main) {
  const folder = mkdtempSync(join(tmpdir(), "webforge-queue-run-"));
  try {
    const gh: Gh = (args) => run("gh", args);
    const { env } = process;
    const url = `${env.GITHUB_SERVER_URL ?? "https://github.com"}/${env.GH_REPO ?? ""}`;
    const io: Io = { gh, mergeTree: mergeTreeIn(folder, url) };
    const [flag, commit = ""] = process.argv.slice(2);
    const push =
      flag === "--replay"
        ? replayed(commit, gh)
        : {
            sender: env.SENDER ?? "",
            headRef: env.HEAD_REF ?? "",
            pr: env.PR ?? "",
            before: env.BEFORE ?? "",
            head: env.HEAD ?? "",
          };
    const { light, why } = decide(push, io);
    console.log(`${light ? "Linux only" : "The full run"}: ${why}.`);
    const output = env.GITHUB_OUTPUT;
    if (output !== undefined && output !== "") {
      appendFileSync(output, `light=${light}\nwhy=${why}\n`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
