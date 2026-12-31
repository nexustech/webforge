// Lists the ready pull requests whose CI has passed while their auto-merge is off, so none sits
// green unseen (CLAUDE.md, Workflow › CI and merging). A stream sends its PR for its merge review
// while CI runs, and tells the coordinating session once it's green, which turns auto-merge on.
// Auto-fix wakes a stream only when its CI fails, so a green PR can sit unseen until someone looks:
// on 28 Nov 2026 three sat for eight hours.
//
// An open, ready PR into `main` from this repository, with auto-merge off, whose latest
// pull-request CI run on its head has passed, is listed in the pinned issue Stuck pull requests by
// merge-queue.yml's hourly `report` job. The coordinating session's own watcher
// (.claude/skills/coordinator-resume/scripts/review-wake.py) reads the same from CI every few
// minutes. Until 31 Dec 2026 such a PR also got a label, which GitHub had refused for nine days
// with nobody told, so the label went and what can't be read now fails the job (#3036; product
// owner, 30 Dec 2026).
// The release pull request waits for a release on purpose (docs/releasing.md), so it's left out.
//
// Usage: node tools/src/awaiting-review.ts [--section <file>]
//   --section <file>  also write the Stuck pull requests issue's section listing the waiting PRs
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
// It only reads, and passes numbers and SHAs from GitHub's API to `gh` as arguments, never through
// a shell, and never checks out or runs a pull request's code.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { writeFileSync } from "node:fs";
import { parseArgs as parseNodeArgs } from "node:util";
import { commitSha, type Gh, gh as realGh } from "@webforge/tools/lib/gh";
import { messageOf } from "@webforge/tools/lib/run";
import { plainTitle } from "@webforge/tools/lib/titles";
import { z } from "zod";

/** The release pull request's branch, which release-please names (docs/releasing.md). The merge
 * queue's `report` job leaves it out by the same name (keep the two in step). */
const RELEASE_BRANCH = /^release-please--/;

/** What `gh pr list --json` gives for an open pull request into `main` ({@link PR_FIELDS}). */
const pullRequestSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  url: z.url(),
  isDraft: z.boolean(),
  isCrossRepository: z.boolean(),
  headRefName: z.string(),
  headRefOid: commitSha,
  autoMergeRequest: z.object({}).loose().nullable(),
});
export type PullRequest = z.infer<typeof pullRequestSchema>;

const PR_FIELDS = Object.keys(pullRequestSchema.shape).join(",");

/** What `gh run list --json` gives for a CI run ({@link RUN_FIELDS}). */
const runSchema = z.object({
  status: z.string(),
  // Empty until the run completes.
  conclusion: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type CiRun = z.infer<typeof runSchema>;

const RUN_FIELDS = Object.keys(runSchema.shape).join(",");

/**
 * Whether `pr` (open, into `main`) can wait for a merge review at all, before its CI is read:
 * ready, from this repository, with auto-merge off, and not the release pull request.
 */
export function isCandidate(pr: PullRequest): boolean {
  return (
    !pr.isDraft &&
    !pr.isCrossRepository &&
    pr.autoMergeRequest === null &&
    !RELEASE_BRANCH.test(pr.headRefName)
  );
}

/**
 * When CI passed on a head, from its pull-request CI runs: the latest run (by when it started)
 * completed successfully, as the merge queue reads "CI passed". `null` while it runs, is held for
 * approval or has failed, and when there's no run yet (a push GitHub hasn't started CI for).
 */
export function passedAt(runs: readonly CiRun[]): string | null {
  const latest = runs.reduce<CiRun | undefined>(
    (last, run) => (last === undefined || run.createdAt > last.createdAt ? run : last),
    undefined,
  );
  if (latest?.status !== "completed" || latest.conclusion !== "success") return null;
  return latest.updatedAt;
}

/** A pull request green with auto-merge off, and since when its CI has been green. */
export interface Waiting {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly passedAt: string;
}

/**
 * The pull requests that wait, longest first: of `open` (those open into `main`), each candidate
 * that `passed` has, by its number, with when CI passed on its head.
 */
export function waitingOf(
  open: readonly PullRequest[],
  passed: ReadonlyMap<number, string>,
): Waiting[] {
  return open
    .filter(isCandidate)
    .flatMap(({ number, title, url }) => {
      const at = passed.get(number);
      return at === undefined ? [] : [{ number, title, url, passedAt: at }];
    })
    .toSorted((a, b) => a.passedAt.localeCompare(b.passedAt) || a.number - b.number);
}

/** How long since `from`, in whole minutes: "45 min", "3 h 5 min". */
export function waited(from: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(from)) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes} min` : `${hours} h ${minutes % 60} min`;
}

/** The Stuck pull requests issue's section: every PR waiting, however briefly. */
export function section(waiting: readonly Waiting[], now: Date): string {
  const lines = [
    "### Green, with auto-merge off",
    "",
    "Ready pull requests into `main` whose CI has passed and whose auto-merge is off,",
    "however briefly: each waits for its merge review, or, reviewed, for its auto-merge, or for",
    "a PR in flight.",
    "",
  ];
  if (waiting.length === 0) {
    lines.push("None.");
  } else {
    lines.push("| Pull request | Since CI passed |", "| --- | --- |");
    for (const pr of waiting) {
      lines.push(
        `| [#${pr.number}](${pr.url}) ${plainTitle(pr.title)} | ${waited(pr.passedAt, now)} |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

/** What `gh` prints for `args`, parsed as JSON: an array of `schema`'s. */
function ghJson<T extends z.ZodType>(schema: T, gh: Gh, args: readonly string[]): z.infer<T>[] {
  return z.array(schema).parse(JSON.parse(gh(args)));
}

/**
 * Reads the pull requests and their CI: the ones that wait, line by line, and the issue's
 * {@link section}. Throws when GitHub can't be read, as a list with a gap would look whole.
 */
export function listAwaitingReview(
  now: Date,
  gh: Gh = realGh,
): { readonly lines: readonly string[]; readonly section: string } {
  const open = ghJson(pullRequestSchema, gh, [
    ...["pr", "list", "--base", "main", "--state", "open", "--limit", "200"],
    ...["--json", PR_FIELDS],
  ]);
  const passed = new Map<number, string>();
  for (const pr of open.filter(isCandidate)) {
    // A pull-request run on the head, as the merge queue reads it (`ci-of.ts`): a "Run workflow"
    // run on the same commit isn't the PR's. Only a held run is missing from this lookup (#1878),
    // and a held run hasn't passed.
    const runs = ghJson(runSchema, gh, [
      ...["run", "list", "--workflow", "ci.yml", "--commit", pr.headRefOid],
      ...["--event", "pull_request", "--json", RUN_FIELDS],
    ]);
    const at = passedAt(runs);
    if (at !== null) passed.set(pr.number, at);
  }
  const waiting = waitingOf(open, passed);
  const lines = waiting.map(
    (pr) =>
      `#${pr.number} is green with auto-merge off: CI passed ${waited(pr.passedAt, now)} ago.`,
  );
  if (lines.length === 0) lines.push("No pull request is green with auto-merge off.");
  return { lines, section: section(waiting, now) };
}

/** What the command line asks for, or what's wrong. */
export function parseArgs(
  args: readonly string[],
): { readonly section?: string } | { readonly error: string } {
  try {
    const { values } = parseNodeArgs({
      args: [...args],
      options: { section: { type: "string" } },
      strict: true,
    });
    return values.section === undefined ? {} : { section: values.section };
  } catch {
    return { error: "Usage: node tools/src/awaiting-review.ts [--section <file>]" };
  }
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(args.error);
    process.exitCode = 2;
  } else {
    try {
      const result = listAwaitingReview(new Date());
      for (const line of result.lines) console.log(line);
      if (args.section !== undefined) writeFileSync(args.section, result.section);
    } catch (error) {
      // All of it: GitHub's own reason comes after the first line.
      console.error(messageOf(error));
      process.exitCode = 1;
    }
  }
}
