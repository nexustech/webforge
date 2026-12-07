// The merge queue's next move (`.github/workflows/merge-queue.yml`, its `next` job; #2132). It
// stands in for GitHub's merge queue, which needs an organisation-owned repository: `main` wants
// "CI passed" on a branch that is up to date with it, pull requests merge themselves with
// auto-merge, and GitHub doesn't update a branch that has fallen behind. This does, one at a time.
//
// It reads the armed pull requests (open, ready, into `main`, from this repository, auto-merge on),
// oldest arming first, and makes one move ({@link nextMove}, which is pure and tested on recorded
// states):
// - A PR with conflicts is skipped: its stream merges `main` in.
// - A PR whose CI failed is skipped, its stream fixes it, unless it's up to date and failed less
//   than {@link FAILED_CI_HOLD_MINUTES} minutes ago: then it holds the queue, as its stream is
//   usually about to re-run a flaky job or push a fix (7 Dec 2026: the queue gave 2107's place to
//   2106 a minute after 2107 failed, 2107 re-ran nine minutes later, and 2106 ran twice).
// - A PR behind `main` is a candidate for the update below.
// - The first PR up to date with `main` is in flight, and the queue waits for it: it approves its
//   CI run when it's held for approval, warns when GitHub won't show the held run, and waits while
//   it runs or hasn't started. Once it's green, the queue waits for auto-merge; but if it's been
//   CLEAN for {@link REARM_AFTER_MINUTES} minutes with "CI passed" green (and armed), GitHub's
//   auto-merge hasn't fired (PRs 1962 and 2021 on 5 Dec, 2128 on 7 Dec), so it re-arms it: auto-merge
//   off, then on with `--squash`, pinned to the head it checked. Once per head, never the release
//   pull request: it records the re-arm in the pinned issue "Stuck pull requests" (below) first,
//   and doesn't re-arm if it can't, never on the PR, as a comment would wake its stream's Auto-fix.
//   It looks at the PR again just before, and leaves it if its head or its arming has changed (a
//   reviewer turning auto-merge off to review new commits). If auto-merge won't go on again, it
//   tries once more, then fails the run and takes the record back. It then waits a few minutes for
//   the merge and, once it has merged, makes the next move in the same run, without waiting for
//   the run the merge starts.
// - A hold, or a green PR whose re-arm isn't due yet, would otherwise wait for whatever starts the
//   workflow next, the hourly run at worst. So the run watches that PR, its CI and `main` once a
//   minute (a few calls each time), for up to {@link FAILED_CI_HOLD_MINUTES} minutes in all, and
//   looks at the whole queue again when the time is up or as soon as one of them changes.
// - With none in flight, it updates the next candidate (docs-only PRs first, as their CI takes
//   seconds, then the oldest arming): `main` merged in, and the CI run that starts approved. One
//   GitHub can't merge `main` into has a conflict, and the next is tried.
// "Behind" comes from comparing the PR's head with `main`, not GitHub's merge state, which reads
// UNKNOWN for a while after every merge.
//
// The re-arms of the last {@link REARM_MEMORY_HOURS} hours live in a hidden block of the Stuck
// pull requests issue's body ({@link rearmBlock}). That issue is the one place both jobs of the
// workflow already write: the `next` job adds each re-arm to it, and the hourly `report` job, which
// rewrites the body, carries the block forward (`--report-section`) and lists the re-arms. An
// edit notifies nobody. Run history would need the logs of every run of the day.
//
// Usage: node tools/src/merge-queue.ts [--dry-run] [--report-section <file>]
//   --dry-run                 only say what it would do: it changes nothing
//   --report-section <file>   instead, write the report's section on the re-arms of the last 24
//                             hours, with the block that carries them, to `file`
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
// The re-arm's calls take the token in `REARM_TOKEN` if it's set, else `GH_TOKEN`: a merge by the
// workflow's own token starts no workflow, so the workflow passes `secrets.RELEASE_PLEASE_TOKEN`
// as `REARM_TOKEN` (the product owner's decision of 7 Dec 2026), and a re-armed PR merges as one
// armed by hand does. It reads
// numbers, SHAs and dates from GitHub and passes them to `gh` as arguments, never through a shell,
// and never checks out or runs a pull request's code.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { appendFileSync, writeFileSync } from "node:fs";
import { parseArgs as parseNodeArgs } from "node:util";
import { type CiState, ciOf, waitForRun } from "@webforge/tools/ci-of";
import { commitSha, type Gh, ghWith, gh as realGh } from "@webforge/tools/lib/gh";
import { messageOf, sleepSync } from "@webforge/tools/lib/run";
import { z } from "zod";

/**
 * How long an up-to-date armed PR whose CI has just failed holds the queue for its stream, in
 * minutes: a look back can tune it (#2132).
 */
export const FAILED_CI_HOLD_MINUTES = 15;

/**
 * How long an armed PR may sit CLEAN with "CI passed" green before the queue re-arms it, in
 * minutes (#2132).
 */
export const REARM_AFTER_MINUTES = 10;

/** How long a re-arm is remembered, and listed in the Stuck pull requests issue, in hours. */
export const REARM_MEMORY_HOURS = 24;

/** How the queue waits for a re-armed PR to merge: 18 looks, 10 s apart, three minutes. */
export const MERGE_WAIT = { tries: 18, pauseMs: 10_000 } as const;

/** How often the queue looks at a PR it watches for a hold or a re-arm that isn't due yet. */
export const WATCH_PAUSE_MS = 60_000;

/** How long the queue waits before turning auto-merge on a second time, when the first failed. */
export const REARM_RETRY_MS = 5000;

/** How the queue waits for an updated branch's new head: 30 looks, 2 s apart. */
export const HEAD_WAIT = { tries: 30, pauseMs: 2000 } as const;

/** The pinned issue the `report` job rewrites each hour. */
export const STUCK_ISSUE = "Stuck pull requests";

/** The CI conclusions the queue skips a PR for: its stream fixes it. */
const FAILED = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE"]);

/**
 * A docs-only PR's files, by the rule of ci.yml's `changes` job (keep the two in step, and the
 * `report` job's): its CI runs nothing but "CI passed" (and the help pages' check), in minutes.
 */
const DOCS_FILE = /^(docs|spec|research)\/|\.md$/;

/** release-please's pull request: its branch and its label until released (docs/releasing.md). */
const RELEASE_BRANCH = /^release-please--/;
const RELEASE_LABEL = "autorelease: pending";

const MINUTE = 60_000;

/** An armed PR, as the queue decides on it. */
export interface QueuedPr {
  readonly number: number;
  readonly branch: string;
  readonly head: string;
  /** GitHub's `mergeStateStatus`: CLEAN, DIRTY (conflicts), BLOCKED, UNKNOWN… */
  readonly mergeState: string;
  /** Commits on `main` the head doesn't have: 0 when it's up to date. */
  readonly behindBy: number;
  /** The head's pull-request CI, as `ci-of.ts` reads it: NONE, WAITING, HELD, RUNNING, SUCCESS
   * or the failure's conclusion. */
  readonly ci: string;
  readonly ciRunId: number;
  /** When a failed CI run ended: read for an up-to-date PR whose CI failed. */
  readonly ciEndedAt?: string | undefined;
  /** When "CI passed" succeeded on the head: read for an up-to-date, CLEAN, green PR. */
  readonly ciPassedAt?: string | undefined;
  /** Whether it changes docs only: read for a PR behind `main`. */
  readonly docsOnly?: boolean | undefined;
  readonly isReleasePr: boolean;
  readonly autoMergeEnabledAt: string;
}

const rearmSchema = z.object({
  pr: z.number().int().positive(),
  head: commitSha,
  at: z.iso.datetime(),
});

/** A re-arm the queue made: which PR, on which head, when. */
export type Rearm = z.infer<typeof rearmSchema>;

/** A PR the queue can update, and the head it expects to replace. */
export interface Candidate {
  readonly number: number;
  readonly branch: string;
  readonly head: string;
}

/**
 * The queue's move, with `notes` on the PRs it passed over. `update`'s candidates are tried in
 * order: the first GitHub can merge `main` into is updated.
 */
export type Move = (
  | {
      readonly kind: "wait";
      readonly number: number;
      readonly why: string;
      /** When its re-arm falls due, for a green PR that isn't merging. */
      readonly dueAt?: string;
    }
  | {
      readonly kind: "hold";
      readonly number: number;
      readonly ci: string;
      readonly failedAt: string;
      readonly until: string;
    }
  | {
      readonly kind: "approve";
      readonly number: number;
      readonly head: string;
      readonly runId: number;
    }
  | { readonly kind: "warn-held"; readonly number: number }
  | {
      readonly kind: "rearm";
      readonly number: number;
      readonly head: string;
      readonly greenSince: string;
    }
  | { readonly kind: "update"; readonly candidates: readonly Candidate[] }
  | { readonly kind: "nothing"; readonly why: string }
) & { readonly notes: readonly string[] };

/** Whole minutes from `from` to `now`, never negative. */
function minutesSince(from: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(from)) / MINUTE));
}

/** The later of two ISO times. */
function later(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/** What the queue does with an up-to-date PR whose CI has passed: waits, or re-arms it. */
function afterSuccess(
  pr: QueuedPr,
  context: { readonly now: Date; readonly rearmed: readonly Rearm[] },
  notes: readonly string[],
): Move {
  const { number, head } = pr;
  const waiting = `#${number} passed CI and is up to date (${pr.mergeState}): waiting for auto-merge.`;
  if (pr.mergeState !== "CLEAN" || pr.ciPassedAt === undefined) {
    return { kind: "wait", number, why: waiting, notes };
  }
  if (pr.isReleasePr) {
    const why = `${waiting} It's the release pull request, which the queue never re-arms: people merge it.`;
    return { kind: "wait", number, why, notes };
  }
  const done = context.rearmed.find((rearm) => rearm.pr === number && rearm.head === head);
  if (done !== undefined) {
    const why =
      `${waiting} The queue re-armed it on this head at ${done.at} and doesn't again: ` +
      `the pinned issue "${STUCK_ISSUE}" lists it for people.`;
    return { kind: "wait", number, why, notes };
  }
  // From its arming too: a PR armed a minute ago on an old green head may be merging now.
  const greenSince = later(pr.ciPassedAt, pr.autoMergeEnabledAt);
  const minutes = minutesSince(greenSince, context.now);
  if (minutes < REARM_AFTER_MINUTES) {
    const why = `${waiting} CLEAN, green and armed for ${minutes} min: re-armed at ${REARM_AFTER_MINUTES}.`;
    const dueAt = new Date(Date.parse(greenSince) + REARM_AFTER_MINUTES * MINUTE).toISOString();
    return { kind: "wait", number, why, dueAt, notes };
  }
  return { kind: "rearm", number, head, greenSince, notes };
}

/**
 * The queue's next move for the armed `prs` at `context.now`, given the re-arms already made
 * (see the file's header). Pure: every fact is gathered first.
 */
export function nextMove(
  prs: readonly QueuedPr[],
  context: { readonly now: Date; readonly rearmed: readonly Rearm[] },
): Move {
  const notes: string[] = [];
  if (prs.length === 0) {
    return { kind: "nothing", why: "No pull requests are waiting to auto-merge.", notes };
  }
  const docs: Candidate[] = [];
  const others: Candidate[] = [];
  const queue = prs.toSorted((a, b) => a.autoMergeEnabledAt.localeCompare(b.autoMergeEnabledAt));
  for (const pr of queue) {
    const { number, branch, head, ci } = pr;
    if (pr.mergeState === "DIRTY") {
      notes.push(`#${number} has conflicts with main: its stream resolves them.`);
      continue;
    }
    if (FAILED.has(ci)) {
      const failedAt = pr.ciEndedAt;
      if (pr.behindBy === 0 && failedAt !== undefined) {
        const until = new Date(Date.parse(failedAt) + FAILED_CI_HOLD_MINUTES * MINUTE);
        if (context.now < until) {
          return { kind: "hold", number, ci, failedAt, until: until.toISOString(), notes };
        }
      }
      notes.push(`#${number} failed CI (${ci}): its stream fixes it.`);
      continue;
    }
    if (pr.behindBy > 0) {
      // A run on a head that is behind can't merge whatever it finds, so it doesn't count as in
      // flight: the update replaces it (CI's concurrency group cancels it).
      (pr.docsOnly === true ? docs : others).push({ number, branch, head });
      continue;
    }
    switch (ci) {
      case "WAITING":
        return { kind: "approve", number, head, runId: pr.ciRunId, notes };
      case "HELD":
        return { kind: "warn-held", number, notes };
      case "RUNNING":
      case "NONE":
        // NONE: just pushed, and GitHub hasn't started its CI yet.
        return {
          kind: "wait",
          number,
          why: `#${number} is in flight (${ci}): waiting for its CI.`,
          notes,
        };
      case "SUCCESS":
        return afterSuccess(pr, context, notes);
      default:
        // Cancelled, or another conclusion: run again once something else moves it on.
        notes.push(
          `#${number}'s CI ended ${ci} on an up-to-date head: push or re-run to try again.`,
        );
    }
  }
  const candidates = [...docs, ...others];
  if (candidates.length === 0) {
    const why = "Nothing to update: every queued pull request is waiting on its stream.";
    return { kind: "nothing", why, notes };
  }
  return { kind: "update", candidates, notes };
}

// The re-arms' block in the Stuck pull requests issue's body.

const BLOCK = /<!-- merge-queue:re-armed (.*?) -->/s;

/** The hidden block that carries `rearms` in the Stuck pull requests issue's body. */
export function rearmBlock(rearms: readonly Rearm[]): string {
  return `<!-- merge-queue:re-armed ${JSON.stringify(rearms)} -->`;
}

/** The re-arms in an issue's body: none when it has no block, or one that doesn't parse. */
export function parseRearms(body: string): Rearm[] {
  const json = BLOCK.exec(body)?.[1];
  if (json === undefined) return [];
  try {
    return z.array(rearmSchema).parse(JSON.parse(json));
  } catch {
    return [];
  }
}

/** The re-arms of the last {@link REARM_MEMORY_HOURS} hours, newest first. */
export function recentRearms(rearms: readonly Rearm[], now: Date): Rearm[] {
  const since = now.getTime() - REARM_MEMORY_HOURS * 60 * MINUTE;
  return rearms
    .filter((rearm) => Date.parse(rearm.at) > since)
    .toSorted((a, b) => b.at.localeCompare(a.at));
}

/** `body` with `rearm` added to its block (made if it has none), older ones dropped. */
export function withRearm(body: string, rearm: Rearm, now: Date): string {
  const block = rearmBlock(recentRearms([rearm, ...parseRearms(body)], now));
  return BLOCK.test(body) ? body.replace(BLOCK, () => block) : `${body.trimEnd()}\n\n${block}\n`;
}

/** "2026-12-07 12:05 UTC". */
function utc(at: string): string {
  return `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;
}

/**
 * The Stuck pull requests issue's section on the re-arms of the last {@link REARM_MEMORY_HOURS}
 * hours, open and merged PRs alike, then the block that carries them to the next hour.
 */
export function rearmSection(rearms: readonly Rearm[], now: Date): string {
  const recent = recentRearms(rearms, now);
  const lines = [
    `### Re-armed by the queue in the last ${REARM_MEMORY_HOURS} hours`,
    "",
    `Armed pull requests that sat CLEAN with "CI passed" green for ${REARM_AFTER_MINUTES} minutes without`,
    "merging, whose auto-merge the merge queue turned off and on again (#2132). It does so once a",
    "head: one still open after it waits for people.",
    "",
  ];
  if (recent.length === 0) {
    lines.push("None.");
  } else {
    lines.push("| Pull request | Head | Re-armed |", "| --- | --- | --- |");
    for (const rearm of recent) {
      lines.push(`| #${rearm.pr} | \`${rearm.head.slice(0, 7)}\` | ${utc(rearm.at)} |`);
    }
  }
  lines.push("", rearmBlock(recent));
  return `${lines.join("\n")}\n`;
}

// Gathering the facts, and making the move.

/** What `gh pr list --json` gives for an open pull request into `main` ({@link PR_FIELDS}). */
const listedPrSchema = z.object({
  number: z.number().int().positive(),
  isDraft: z.boolean(),
  isCrossRepository: z.boolean(),
  headRefName: z.string(),
  headRefOid: commitSha,
  mergeStateStatus: z.string(),
  autoMergeRequest: z.object({ enabledAt: z.iso.datetime() }).loose().nullable(),
  labels: z.array(z.object({ name: z.string() })),
});

const PR_FIELDS = Object.keys(listedPrSchema.shape).join(",");

const checkRunsSchema = z.array(
  z.object({ conclusion: z.string().nullable(), completed_at: z.iso.datetime().nullable() }),
);

const issueSchema = z.object({ number: z.number().int().positive(), title: z.string() });

const REPO = "repos/{owner}/{repo}";

/** What `gh` printed, one trimmed value. */
function one<T extends z.ZodType>(schema: T, out: string): z.infer<T> {
  return schema.parse(out.trim());
}

/** Commits on `main` that `head` doesn't have. */
function behindBy(head: string, gh: Gh): number {
  const out = gh(["api", `${REPO}/compare/main...${head}`, "--jq", ".behind_by"]);
  return one(z.string().regex(/^\d+$/).transform(Number), out);
}

/** When the latest successful "CI passed" on `head` completed, if one has. */
function ciPassedAt(head: string, gh: Gh): string | undefined {
  const runs = checkRunsSchema.parse(
    JSON.parse(
      gh([
        ...["api", `${REPO}/commits/${head}/check-runs?check_name=CI%20passed`],
        ...["--jq", "[.check_runs[] | {conclusion, completed_at}]"],
      ]),
    ),
  );
  return runs
    .filter((run) => run.conclusion === "success")
    .map((run) => run.completed_at)
    .filter((at) => at !== null)
    .toSorted()
    .at(-1);
}

/** When CI run `id` last changed: when it failed, for a run that has. */
function runEndedAt(id: number, gh: Gh): string {
  return one(z.iso.datetime(), gh(["api", `${REPO}/actions/runs/${id}`, "--jq", ".updated_at"]));
}

/** Whether PR `number` changes docs only ({@link DOCS_FILE}). */
function docsOnly(number: number, gh: Gh): boolean {
  const out = gh(["api", `${REPO}/pulls/${number}/files`, "--paginate", "--jq", ".[].filename"]);
  return out
    .split("\n")
    .filter((file) => file !== "")
    .every((file) => DOCS_FILE.test(file));
}

/**
 * The armed PRs, oldest arming first, with the facts {@link nextMove} needs: each read only where
 * it can matter, to spare the job token's 1,000 calls an hour.
 */
export function gatherQueue(gh: Gh, ci: (head: string) => CiState): QueuedPr[] {
  const listed = z
    .array(listedPrSchema)
    .parse(
      JSON.parse(
        gh([
          ...["pr", "list", "--base", "main", "--state", "open", "--limit", "100"],
          ...["--json", PR_FIELDS],
        ]),
      ),
    );
  const queue: QueuedPr[] = [];
  for (const pr of listed) {
    if (pr.autoMergeRequest === null || pr.isDraft || pr.isCrossRepository) continue;
    const head = pr.headRefOid;
    const behind = behindBy(head, gh);
    const found = ci(head);
    const upToDate = behind === 0;
    // A PR with conflicts is skipped, whatever else is true of it.
    const clear = pr.mergeStateStatus !== "DIRTY";
    queue.push({
      number: pr.number,
      branch: pr.headRefName,
      head,
      mergeState: pr.mergeStateStatus,
      behindBy: behind,
      ci: found.state,
      ciRunId: found.id,
      ciEndedAt:
        upToDate && clear && FAILED.has(found.state) && found.id !== 0
          ? runEndedAt(found.id, gh)
          : undefined,
      ciPassedAt:
        upToDate && found.state === "SUCCESS" && pr.mergeStateStatus === "CLEAN"
          ? ciPassedAt(head, gh)
          : undefined,
      docsOnly:
        behind > 0 && clear && !FAILED.has(found.state) ? docsOnly(pr.number, gh) : undefined,
      isReleasePr:
        RELEASE_BRANCH.test(pr.headRefName) || pr.labels.some((l) => l.name === RELEASE_LABEL),
      autoMergeEnabledAt: pr.autoMergeRequest.enabledAt,
    });
  }
  return queue.toSorted((a, b) => a.autoMergeEnabledAt.localeCompare(b.autoMergeEnabledAt));
}

/** The open Stuck pull requests issue, by title (not search, whose index lags), and its body. */
export function readStuckIssue(
  gh: Gh,
): { readonly number: number; readonly body: string } | undefined {
  const issues = z
    .array(issueSchema)
    .parse(
      JSON.parse(
        gh(["issue", "list", "--state", "open", "--limit", "200", "--json", "number,title"]),
      ),
    );
  const issue = issues.find((each) => each.title === STUCK_ISSUE);
  if (issue === undefined) return undefined;
  const body = gh(["api", `${REPO}/issues/${issue.number}`, "--jq", '.body // ""']);
  return { number: issue.number, body: body.replace(/\n$/, "") };
}

/** What the queue runs with: `gh`, with another token where asked, its clock, and how it waits. */
export interface Io {
  readonly gh: Gh;
  /** `gh` with `env` over the environment: the re-arm's token. */
  readonly ghWith: (env: Readonly<Record<string, string>>) => Gh;
  /** `ci-of.ts`'s lookup, and its `--wait`. */
  readonly ciOf: (head: string) => CiState;
  readonly waitForCi: (head: string) => CiState;
  readonly now: () => Date;
  readonly pause: (ms: number) => void;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly log: (line: string) => void;
  /** Fails the run once it ends: a PR it left unarmed. */
  readonly fail: () => void;
}

/** The real {@link Io}. */
export const realIo: Io = {
  gh: realGh,
  ghWith,
  ciOf: (head) => ciOf(head, realGh),
  waitForCi: (head) => waitForRun(head, realGh, sleepSync),
  now: () => new Date(),
  pause: sleepSync,
  env: process.env,
  log: (line) => console.log(line),
  fail: () => {
    process.exitCode = 1;
  },
};

/** The first line of a failed call's message. */
function firstLine(error: unknown): string {
  return messageOf(error).split("\n")[0] ?? "";
}

/** Approves the PR's CI run held on `commit`, once it appears (the bash's `approve_ci`). */
function approveCi(commit: string, io: Io, say: (line: string) => void): void {
  const { id, state } = io.waitForCi(commit);
  if (state === "WAITING") {
    io.gh(["api", "-X", "POST", `${REPO}/actions/runs/${id}/approve`]);
    say(`Approved CI run ${id}.`);
  } else if (state === "HELD") {
    say(
      `::warning::A CI run for ${commit} is held for approval, but GitHub's lists don't show it: approve it in Actions (#1878).`,
    );
  } else if (state === "NONE") {
    say(`::warning::No CI run appeared for ${commit}: push to the branch to start one.`);
  }
}

/** Merges `main` into the first candidate GitHub can, and approves its new CI run. */
function update(
  candidates: readonly Candidate[],
  dryRun: boolean,
  io: Io,
  say: (line: string) => void,
): void {
  for (const { number, branch, head } of candidates) {
    say(`#${number} is behind main: merging main into ${branch} and running CI.`);
    if (dryRun) return;
    try {
      io.gh([
        ...["api", "-X", "PUT", `${REPO}/pulls/${number}/update-branch`],
        ...["-f", `expected_head_sha=${head}`],
      ]);
    } catch {
      say(`#${number} couldn't take main (a conflict): its stream resolves it.`);
      continue;
    }
    // GitHub updates the branch in the background: approve its CI once the new head is there.
    let latest = head;
    for (let look = 0; look < HEAD_WAIT.tries && latest === head; look++) {
      if (look > 0) io.pause(HEAD_WAIT.pauseMs);
      latest = one(commitSha, io.gh(["api", `${REPO}/pulls/${number}`, "--jq", ".head.sha"]));
    }
    approveCi(latest, io, say);
    return;
  }
  say("Nothing to update: every queued pull request is waiting on its stream.");
}

/** A PR as `gh pr view --json state,headRefOid,autoMergeRequest` gives it. */
const viewSchema = z.object({
  state: z.string(),
  headRefOid: commitSha,
  autoMergeRequest: z.object({}).loose().nullable(),
});

/** PR `number`'s state, head and arming, now. */
function viewPr(number: number, gh: Gh): z.infer<typeof viewSchema> {
  return viewSchema.parse(
    JSON.parse(gh(["pr", "view", String(number), "--json", "state,headRefOid,autoMergeRequest"])),
  );
}

/** `body` without `rearm` in its block: a re-arm that didn't happen after all. */
export function withoutRearm(body: string, rearm: Rearm): string {
  if (!BLOCK.test(body)) return body;
  const kept = parseRearms(body).filter((each) => each.pr !== rearm.pr || each.head !== rearm.head);
  return body.replace(BLOCK, () => rearmBlock(kept));
}

/** Takes `rearm` back out of the Stuck pull requests issue's block, saying if it can't. */
function forgetRearm(rearm: Rearm, io: Io, say: (line: string) => void): void {
  try {
    const issue = readStuckIssue(io.gh);
    if (issue === undefined) return;
    const body = withoutRearm(issue.body, rearm);
    io.gh(["api", "-X", "PATCH", `${REPO}/issues/${issue.number}`, "-f", `body=${body}`]);
  } catch (error) {
    say(
      `::warning::Couldn't take #${rearm.pr}'s re-arm back out of "${STUCK_ISSUE}": ${firstLine(error)}`,
    );
  }
}

/**
 * Adds `rearm` to the Stuck pull requests issue's block, making the issue if there's none.
 * Whether it could: the queue re-arms a head only once that's recorded, as the re-arm's own
 * `auto_merge_enabled` event starts the next run, which would otherwise re-arm it again.
 */
function recordRearm(rearm: Rearm, io: Io, say: (line: string) => void): boolean {
  try {
    const issue = readStuckIssue(io.gh);
    const now = io.now();
    if (issue === undefined) {
      const body = withRearm(
        "Written each hour by the Merge queue workflow (#1523), which replaces anything written here.",
        rearm,
        now,
      );
      io.gh(["issue", "create", "--title", STUCK_ISSUE, "--body", body]);
    } else {
      const body = withRearm(issue.body, rearm, now);
      io.gh(["api", "-X", "PATCH", `${REPO}/issues/${issue.number}`, "-f", `body=${body}`]);
    }
    say(`Recorded the re-arm in the pinned issue "${STUCK_ISSUE}".`);
    return true;
  } catch (error) {
    say(
      `::warning::Couldn't record #${rearm.pr}'s re-arm in "${STUCK_ISSUE}", so it isn't re-armed: ${firstLine(error)}`,
    );
    return false;
  }
}

/** Whether PR `number` has merged, looked for up to {@link MERGE_WAIT}'s three minutes. */
function waitForMerge(number: number, io: Io): boolean {
  for (let look = 0; look < MERGE_WAIT.tries; look++) {
    io.pause(MERGE_WAIT.pauseMs);
    const { state } = z
      .object({ state: z.string() })
      .parse(JSON.parse(io.gh(["pr", "view", String(number), "--json", "state"])));
    if (state === "MERGED") return true;
  }
  return false;
}

/**
 * Turns PR `number`'s auto-merge off and on again (`--squash`, pinned to `head`), with
 * `REARM_TOKEN` if it's set, once the PR is as the queue saw it and the re-arm is recorded, and
 * waits for the merge when `waitAfter`. Whether it merged.
 */
function rearm(
  move: { readonly number: number; readonly head: string; readonly greenSince: string },
  options: { readonly dryRun: boolean; readonly waitAfter: boolean },
  io: Io,
  say: (line: string) => void,
): boolean {
  const { number, head } = move;
  const minutes = minutesSince(move.greenSince, io.now());
  say(
    `#${number} has sat CLEAN, armed and green for ${minutes} min without merging: ` +
      "re-arming it (auto-merge off, then on with --squash).",
  );
  if (options.dryRun) return false;
  // Just before: a reviewer may have turned auto-merge off to review new commits since.
  const now = viewPr(number, io.gh);
  if (now.state !== "OPEN" || now.headRefOid !== head || now.autoMergeRequest === null) {
    say(
      `#${number} changed since the queue looked (its head, arming or state): it isn't re-armed.`,
    );
    return false;
  }
  const record = { pr: number, head, at: io.now().toISOString() };
  if (!recordRearm(record, io, say)) return false;
  // `||`: an unset secret reaches the step as an empty string.
  const token = io.env.REARM_TOKEN || io.env.GH_TOKEN;
  const gh = token === undefined || token === "" ? io.gh : io.ghWith({ GH_TOKEN: token });
  try {
    gh(["pr", "merge", String(number), "--disable-auto"]);
  } catch (error) {
    say(
      `::warning::Couldn't turn #${number}'s auto-merge off, so it's still armed: ${firstLine(error)}. ` +
        "The queue doesn't try this head again.",
    );
    return false;
  }
  // Pinned to the head checked above: never arms commits pushed since.
  const enable = ["pr", "merge", String(number), "--auto", "--squash", "--match-head-commit", head];
  let enabled = false;
  for (let attempt = 0; attempt < 2 && !enabled; attempt++) {
    if (attempt > 0) io.pause(REARM_RETRY_MS);
    try {
      gh(enable);
      enabled = true;
    } catch (error) {
      say(
        `::${attempt === 0 ? "warning" : "error"}::#${number}'s auto-merge didn't go on again: ${firstLine(error)}.` +
          (attempt === 0
            ? " Trying once more."
            : ` Turn it on: gh pr merge ${number} --auto --squash`),
      );
    }
  }
  if (!enabled) {
    // Unarmed, it leaves the queue: the record is taken back, and the run fails so it's seen.
    forgetRearm(record, io, say);
    io.fail();
    return false;
  }
  if (!options.waitAfter) return false;
  if (waitForMerge(number, io)) {
    say(`#${number} merged: the queue's next move follows.`);
    return true;
  }
  const waited = (MERGE_WAIT.tries * MERGE_WAIT.pauseMs) / MINUTE;
  say(
    `#${number} hasn't merged ${waited} minutes after its re-arm: the pinned issue "${STUCK_ISSUE}" lists it for people.`,
  );
  return false;
}

/**
 * What the queue watches of PR `number` while it waits on a timed move: its state, head and
 * arming, its head's CI, and `main`.
 */
function lookAt(number: number, io: Io): string {
  const pr = viewPr(number, io.gh);
  const ci = io.ciOf(pr.headRefOid).state;
  const main = one(commitSha, io.gh(["api", `${REPO}/commits/main`, "--jq", ".sha"]));
  return `${pr.state} ${pr.headRefOid} ${pr.autoMergeRequest !== null} ${ci} ${main}`;
}

/**
 * Watches PR `number` once every {@link WATCH_PAUSE_MS} until `until`, returning early when it,
 * its CI or `main` changes, so the queue looks again at once. A failed look fails the run, as a
 * failed read of the queue does.
 */
function watch(number: number, until: number, io: Io, say: (line: string) => void): void {
  say(
    `Watching #${number} until ${utc(new Date(until).toISOString())}: the queue looks again then, ` +
      "or as soon as it, its CI or main changes.",
  );
  const first = lookAt(number, io);
  while (io.now().getTime() < until) {
    io.pause(Math.min(WATCH_PAUSE_MS, until - io.now().getTime()));
    if (io.now().getTime() < until && lookAt(number, io) !== first) {
      say(`#${number}, its CI or main has changed: looking at the queue again.`);
      return;
    }
  }
}

/** The hold, in words. */
function holdLine(move: Extract<Move, { kind: "hold" }>, now: Date): string {
  const ago = minutesSince(move.failedAt, now);
  const left = Math.max(1, Math.ceil((Date.parse(move.until) - now.getTime()) / MINUTE));
  return (
    `#${move.number} failed CI (${move.ci}) ${ago} min ago on an up-to-date head: holding the queue ` +
    `${left} more min for its stream (${FAILED_CI_HOLD_MINUTES} min after a failure).`
  );
}

/**
 * Reads the queue, makes its move (or, on a dry run, says what it would be) and looks again: after
 * a re-arm that merged, and after watching a hold or a re-arm not yet due for up to
 * {@link FAILED_CI_HOLD_MINUTES} minutes in all. Gives what it said, line by line.
 */
export function runQueue(options: { readonly dryRun: boolean }, io: Io): string[] {
  const lines: string[] = [];
  const say = (line: string) => {
    lines.push(line);
    io.log(line);
  };
  const watchEnds = io.now().getTime() + FAILED_CI_HOLD_MINUTES * MINUTE;
  let waitedForMerge = false;
  for (;;) {
    const rearmed = parseRearms(readStuckIssue(io.gh)?.body ?? "");
    const prs = gatherQueue(io.gh, io.ciOf);
    for (const pr of prs) {
      say(
        `#${pr.number} ${pr.branch} ${pr.head.slice(0, 7)} ${pr.mergeState}, behind ${pr.behindBy}, CI ${pr.ci}`,
      );
    }
    const move = nextMove(prs, { now: io.now(), rearmed });
    for (const note of move.notes) say(note);
    switch (move.kind) {
      case "wait":
      case "hold": {
        say(move.kind === "hold" ? holdLine(move, io.now()) : move.why);
        const due = move.kind === "hold" ? move.until : move.dueAt;
        // Each watch ends by `watchEnds` and each look passes time, so this ends.
        if (options.dryRun || due === undefined || io.now().getTime() >= watchEnds) return lines;
        watch(move.number, Math.min(Date.parse(due), watchEnds), io, say);
        continue;
      }
      case "nothing":
        say(move.why);
        return lines;
      case "approve":
        say(`#${move.number}'s CI is held for approval: approving it.`);
        if (!options.dryRun) approveCi(move.head, io, say);
        return lines;
      case "warn-held":
        say(
          `::warning::#${move.number}'s CI is held for approval, but GitHub's lists don't show the run: approve it in Actions (#1878).`,
        );
        return lines;
      case "update":
        update(move.candidates, options.dryRun, io, say);
        return lines;
      case "rearm": {
        // One wait for a merge a run: a second re-arm is left to the next run.
        const merged = rearm(move, { dryRun: options.dryRun, waitAfter: !waitedForMerge }, io, say);
        waitedForMerge = true;
        if (!merged) return lines;
      }
    }
  }
}

/** The run's summary: what the queue said, and its two waits. */
export function summary(lines: readonly string[]): string {
  return [
    "### Merge queue",
    "",
    `It holds the queue ${FAILED_CI_HOLD_MINUTES} min for an up-to-date armed PR whose CI has just failed, and re-arms one`,
    `left CLEAN with "CI passed" green for ${REARM_AFTER_MINUTES} min (\`tools/src/merge-queue.ts\`, #2132).`,
    "",
    ...lines.map((line) => `- ${line.replace(/^::(warning|error)::/, "")}`),
    "",
  ].join("\n");
}

/** What the command line asks for, or what's wrong. */
export function parseArgs(
  args: readonly string[],
): { readonly dryRun: boolean; readonly reportSection?: string } | { readonly error: string } {
  try {
    const { values } = parseNodeArgs({
      args: [...args],
      options: { "dry-run": { type: "boolean" }, "report-section": { type: "string" } },
      strict: true,
    });
    const dryRun = values["dry-run"] === true;
    const reportSection = values["report-section"];
    return reportSection === undefined ? { dryRun } : { dryRun, reportSection };
  } catch {
    return {
      error: "Usage: node tools/src/merge-queue.ts [--dry-run] [--report-section <file>]",
    };
  }
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(args.error);
    process.exitCode = 2;
  } else {
    try {
      if (args.reportSection !== undefined) {
        const body = readStuckIssue(realGh)?.body ?? "";
        const section = rearmSection(parseRearms(body), new Date());
        writeFileSync(args.reportSection, section);
        console.log(section);
      } else {
        const lines = runQueue({ dryRun: args.dryRun }, realIo);
        const file = process.env.GITHUB_STEP_SUMMARY;
        if (file !== undefined && file !== "") appendFileSync(file, summary(lines));
      }
    } catch (error) {
      console.error(messageOf(error));
      process.exitCode = 1;
    }
  }
}
