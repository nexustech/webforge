// Flags the ready pull requests whose CI has passed while their auto-merge is off, so none sits
// green unseen (CLAUDE.md, Workflow › CI and merging). A stream sends its PR for its merge review
// while CI runs, and tells the coordinating session once it's green, which turns auto-merge on.
// Auto-fix wakes a stream only when its CI fails, so a green PR can sit unseen until someone looks:
// on 28 Nov 2026 three sat for eight hours.
//
// An open, ready PR into `main` from this repository, with auto-merge off, whose latest
// pull-request CI run on its head has passed, gets the label `awaiting merge review` and, once per
// head, a comment saying so (found again by a hidden marker). It loses the label once auto-merge is
// on, it goes back to draft or closes, its base moves off `main`, or a new push starts CI again.
// The release pull request waits for a release on purpose (docs/releasing.md), so it's left out.
//
// Usage: node tools/src/awaiting-review.ts [--dry-run] [--section <file>]
//   --dry-run         only say what would change
//   --section <file>  also write the Stuck pull requests issue's section listing the waiting PRs
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
// `.github/workflows/awaiting-review.yml` runs it when CI starts or finishes and when auto-merge,
// draft or closing changes a PR; merge-queue.yml's hourly `report` job runs it as the backstop.
// It reads numbers, SHAs and dates from GitHub's API and passes them to `gh` as arguments, never
// through a shell, and never checks out or runs a pull request's code.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs as parseNodeArgs } from "node:util";
import { z } from "zod";

/** The label on a ready pull request whose CI has passed while its auto-merge is off. */
export const LABEL = "awaiting merge review";

const LABEL_COLOUR = "fbca04";
const LABEL_DESCRIPTION =
  "CI passed, auto-merge off: its merge review, or auto-merge once reviewed";

/** The release pull request's branch, which release-please names (docs/releasing.md). The merge
 * queue's `report` job leaves it out by the same name (keep the two in step). */
const RELEASE_BRANCH = /^release-please--/;

const sha = z.string().regex(/^[0-9a-f]{40}$/);

/** What `gh pr list --json` gives for an open pull request into `main` ({@link PR_FIELDS}). */
const pullRequestSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  url: z.url(),
  isDraft: z.boolean(),
  isCrossRepository: z.boolean(),
  headRefName: z.string(),
  headRefOid: sha,
  autoMergeRequest: z.object({}).loose().nullable(),
  labels: z.array(z.object({ name: z.string() })),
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

/** The hidden line that marks the comment posted for `head`, so it's posted once. */
export function marker(head: string): string {
  return `<!-- awaiting-merge-review head=${head} -->`;
}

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
  readonly head: string;
  readonly passedAt: string;
}

/** What to change: labels to add and take off, comments due, and every PR that waits. */
export interface Plan {
  readonly add: readonly number[];
  readonly remove: readonly number[];
  readonly comment: readonly Waiting[];
  /** Longest wait first. */
  readonly waiting: readonly Waiting[];
}

/**
 * Which pull requests get or lose the label, and which are due a comment.
 * - `open`: the open pull requests into `main`.
 * - `labelled`: every pull request with the label, by search: open or not, into `main` or not.
 *   It can lag, so an open PR's own labels count instead.
 * - `passed`: when CI passed on each candidate's head (by PR number), for those it has.
 * - `commented`: the heads each waiting PR already has a comment for.
 */
export function plan(input: {
  readonly open: readonly PullRequest[];
  readonly labelled: readonly number[];
  readonly passed: ReadonlyMap<number, string>;
  readonly commented: ReadonlyMap<number, ReadonlySet<string>>;
}): Plan {
  const waiting: Waiting[] = [];
  for (const pr of input.open) {
    const at = input.passed.get(pr.number);
    if (at === undefined || !isCandidate(pr)) continue;
    const { number, title, url, headRefOid: head } = pr;
    waiting.push({ number, title, url, head, passedAt: at });
  }
  waiting.sort((a, b) => a.passedAt.localeCompare(b.passedAt) || a.number - b.number);
  const waits = new Set(waiting.map((pr) => pr.number));
  const open = new Set(input.open.map((pr) => pr.number));
  const labelled = new Set(input.labelled.filter((number) => !open.has(number)));
  for (const pr of input.open) {
    if (pr.labels.some((label) => label.name === LABEL)) labelled.add(pr.number);
  }
  return {
    add: waiting.filter((pr) => !labelled.has(pr.number)).map((pr) => pr.number),
    remove: [...labelled].filter((number) => !waits.has(number)).sort((a, b) => a - b),
    comment: waiting.filter((pr) => !input.commented.get(pr.number)?.has(pr.head)),
    waiting,
  };
}

/** The comment posted once CI passes on `head`. */
export function comment(head: string): string {
  return [
    marker(head),
    `CI passed on \`${head.slice(0, 7)}\`, with auto-merge off.`,
    "",
    "Its stream tells the coordinating session it's green, or sends it for its merge review if " +
      "it hasn't yet. The coordinating session turns auto-merge on once its review has passed on " +
      `this head (CLAUDE.md, Workflow › CI and merging). Until then it carries the \`${LABEL}\` ` +
      "label and is listed in the pinned issue **Stuck pull requests**. (A PR whose auto-merge is " +
      "held while another is in flight keeps it until auto-merge is on.)",
  ].join("\n");
}

/** How long since `from`, in whole minutes: "45 min", "3 h 5 min". */
export function waited(from: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(from)) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes} min` : `${hours} h ${minutes % 60} min`;
}

/**
 * A title as a table cell: no tabs, pipes or backslashes, and an @ that can't mention anyone, as
 * the merge queue's `report` job writes its own table in the same issue (keep the two in step).
 */
function cell(title: string): string {
  return title.replace(/[|\t\\]/g, " ").replaceAll("@", "@​");
}

/** The Stuck pull requests issue's section: every PR waiting, however briefly. */
export function section(waiting: readonly Waiting[], now: Date): string {
  const lines = [
    "### Green, with auto-merge off",
    "",
    `Ready pull requests into \`main\` whose CI has passed and whose auto-merge is off, labelled \`${LABEL}\`,`,
    "however briefly: each waits for its merge review, or, reviewed, for its auto-merge, or for",
    "a PR in flight.",
    "",
  ];
  if (waiting.length === 0) {
    lines.push("None.");
  } else {
    lines.push("| Pull request | Since CI passed |", "| --- | --- |");
    for (const pr of waiting) {
      lines.push(`| [#${pr.number}](${pr.url}) ${cell(pr.title)} | ${waited(pr.passedAt, now)} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Runs GitHub's CLI with `args` and gives what it printed. */
export type Gh = (args: readonly string[]) => string;

/** {@link Gh} on the real `gh`, which fails on a failing command (stage-rollout.ts has its twin). */
const realGh: Gh = (args) =>
  execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const ISSUE = "repos/{owner}/{repo}/issues";

/** What `gh` prints for `args`, parsed as JSON: an array of `schema`'s. */
function ghJson<T extends z.ZodType>(schema: T, gh: Gh, args: readonly string[]): z.infer<T>[] {
  return z.array(schema).parse(JSON.parse(gh(args)));
}

/** The heads `number` already has a comment for, from this workflow's bot alone. */
function commentedHeads(number: number, gh: Gh): Set<string> {
  const out = gh([
    "api",
    `${ISSUE}/${number}/comments`,
    "--paginate",
    "--jq",
    '.[] | select(.user.login == "github-actions[bot]") | .body' +
      ' | scan("<!-- awaiting-merge-review head=([0-9a-f]{40}) -->") | .[0]',
  ]);
  return new Set(z.array(sha).parse(out.split("\n").filter((line) => line !== "")));
}

/**
 * Reads the pull requests and their CI, then labels, comments and takes labels off (or, on a dry
 * run, only says so). Gives what it did, line by line, and the issue's {@link section}. A change
 * GitHub refuses for one PR is reported as a warning and the rest go on.
 */
export function flagAwaitingReview(
  options: { readonly dryRun: boolean; readonly now: Date },
  gh: Gh = realGh,
): { readonly lines: readonly string[]; readonly section: string } {
  const open = ghJson(pullRequestSchema, gh, [
    ...["pr", "list", "--base", "main", "--state", "open", "--limit", "200"],
    ...["--json", PR_FIELDS],
  ]);
  // By search, which can lag a change by a minute; the open PRs' own labels above can't.
  const labelled = ghJson(z.object({ number: z.number().int().positive() }), gh, [
    ...["pr", "list", "--state", "all", "--label", LABEL, "--limit", "200"],
    ...["--json", "number"],
  ]).map((pr) => pr.number);
  const passed = new Map<number, string>();
  const commented = new Map<number, ReadonlySet<string>>();
  for (const pr of open.filter(isCandidate)) {
    // A pull-request run on the head, as the merge queue reads it (`ci-of.ts`): a "Run workflow"
    // run on the same commit isn't the PR's. Only a held run is missing from this lookup (#1878),
    // and a held run hasn't passed.
    const runs = ghJson(runSchema, gh, [
      ...["run", "list", "--workflow", "ci.yml", "--commit", pr.headRefOid],
      ...["--event", "pull_request", "--json", RUN_FIELDS],
    ]);
    const at = passedAt(runs);
    if (at === null) continue;
    passed.set(pr.number, at);
    commented.set(pr.number, commentedHeads(pr.number, gh));
  }
  const changes = plan({ open, labelled, passed, commented });

  const lines: string[] = [];
  /** Runs `args`, or on a dry run says it would; `what` says what it does. */
  const act = (what: string, args: readonly string[]): boolean => {
    if (options.dryRun) {
      lines.push(`Would ${what}.`);
      return true;
    }
    try {
      gh(args);
      lines.push(`Done: ${what}.`);
      return true;
    } catch (error) {
      const why = error instanceof Error ? error.message.split("\n")[0] : String(error);
      lines.push(`::warning::Couldn't ${what}: ${why}`);
      return false;
    }
  };
  // Creates the label, or leaves it as it is (`--force` only sets its colour and description).
  const label =
    changes.add.length === 0 ||
    act(`make sure the label "${LABEL}" exists`, [
      ...["label", "create", LABEL, "--color", LABEL_COLOUR],
      ...["--description", LABEL_DESCRIPTION, "--force"],
    ]);
  for (const number of label ? changes.add : []) {
    act(`label #${number} "${LABEL}"`, [
      ...["api", "-X", "POST", `${ISSUE}/${number}/labels`],
      ...["-f", `labels[]=${LABEL}`],
    ]);
  }
  for (const pr of changes.comment) {
    act(`comment on #${pr.number}: CI passed on ${pr.head.slice(0, 7)}`, [
      ...["api", "-X", "POST", `${ISSUE}/${pr.number}/comments`],
      ...["-f", `body=${comment(pr.head)}`],
    ]);
  }
  for (const number of changes.remove) {
    act(`take "${LABEL}" off #${number}`, [
      "api",
      "-X",
      "DELETE",
      `${ISSUE}/${number}/labels/${encodeURIComponent(LABEL)}`,
    ]);
  }
  for (const pr of changes.waiting) {
    lines.push(
      `#${pr.number} is green with auto-merge off: CI passed ${waited(pr.passedAt, options.now)} ago.`,
    );
  }
  if (lines.length === 0) lines.push("No pull request is green with auto-merge off.");
  return { lines, section: section(changes.waiting, options.now) };
}

/** What the command line asks for, or what's wrong. */
export function parseArgs(
  args: readonly string[],
): { readonly dryRun: boolean; readonly section?: string } | { readonly error: string } {
  try {
    const { values } = parseNodeArgs({
      args: [...args],
      options: { "dry-run": { type: "boolean" }, section: { type: "string" } },
      strict: true,
    });
    const dryRun = values["dry-run"] === true;
    return values.section === undefined ? { dryRun } : { dryRun, section: values.section };
  } catch {
    return { error: "Usage: node tools/src/awaiting-review.ts [--dry-run] [--section <file>]" };
  }
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(args.error);
    process.exitCode = 2;
  } else {
    try {
      const result = flagAwaitingReview({ dryRun: args.dryRun, now: new Date() });
      for (const line of result.lines) console.log(line);
      if (args.section !== undefined) writeFileSync(args.section, result.section);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  }
}
