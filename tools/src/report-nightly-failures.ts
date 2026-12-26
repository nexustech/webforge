// Reports each job that failed in the nightly CI run on `main`, so a failure reaches someone
// (#2215). Pull requests don't run macOS's E2E (#2910), so a fault
// that only macOS shows is first seen at night; and nothing read the nightly run before: on
// 7 Dec 2026 a Windows failure went unseen until the coordinator looked (#2216).
//
// For each failed job, an open issue labelled `found-by/ci` that names the job in a hidden marker
// gets a comment saying which run, which commit and which tests failed; with none, one is opened,
// labelled `type/bug` and `found-by/ci`, as CLAUDE.md asks of a bug CI found. A job that fails
// night after night gathers its runs on one issue. A comment also lists the commits merged since the
// last nightly run in which that job passed, as a day's merges share the blame (#2910): not since
// the last green night, as a night that ran only the audit is green, and one can fail elsewhere. A re-run of the same nightly run edits its
// comment rather than adding another, found by the run's own marker.
//
// Usage: node tools/src/report-nightly-failures.ts --run <id> [--attempt <n>] [--dry-run]
//   --run <id>       the CI run to report on
//   --attempt <n>    its attempt (default 1)
//   --dry-run        only say what would be filed
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
// ci.yml's `report-nightly` job runs it when the nightly run's "CI passed" fails. It passes job
// names, numbers and log lines to `gh` as arguments, never through a shell.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { parseArgs as parseNodeArgs } from "node:util";
import { logArgs, logLineText } from "@webforge/tools/lib/ci-runs";
import { commitSha, type Gh, gh as realGh } from "@webforge/tools/lib/gh";
import { plainTitle } from "@webforge/tools/lib/titles";
import { z } from "zod";

/** The labels of an issue this files, as CLAUDE.md asks of a bug CI found. */
export const LABELS = ["type/bug", "found-by/ci"] as const;

/**
 * The one required check. Its failure mostly says another job failed, so it's reported only when
 * none did: a job was skipped by mistake, or a step of its own failed (#2910).
 */
const CI_PASSED = "CI passed";

/** This report's own job, never reported. */
const REPORT = "Report nightly failures";

/**
 * The conclusions reported: a failed job, and one cancelled, which in a run that wasn't itself
 * cancelled is a job that ran past its `timeout-minutes`. ci.yml's `report-nightly` doesn't run for
 * a cancelled run (`!cancelled()`), as one started on `main` while the nightly runs cancels it.
 */
const REPORTED = new Set(["failure", "timed_out", "cancelled"]);

/** The most failed tests a comment lists. */
const MAX_TESTS = 20;

/** The most merges a comment lists. */
const MAX_MERGES = 50;

/** How many earlier nights are read for one in which a job passed. */
const NIGHTS = 14;

/** A job of the run, as `gh api …/attempts/<n>/jobs` gives it ({@link JOB_JQ}). */
const jobSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  conclusion: z.string().nullable(),
  url: z.url(),
});
export type Job = z.infer<typeof jobSchema>;

const JOB_JQ = ".jobs[] | {id, name, conclusion, url: .html_url}";

/** The run, as `gh api …/runs/<id>` gives it. */
const runSchema = z.object({ head_sha: commitSha, created_at: z.string(), html_url: z.url() });
export type Run = z.infer<typeof runSchema>;

/** An open issue labelled `found-by/ci`. */
const issueSchema = z.object({ number: z.number().int().positive(), body: z.string() });
export type Issue = z.infer<typeof issueSchema>;

/** A comment on an issue, by its id. */
const commentSchema = z.object({ id: z.number().int().positive(), body: z.string() });
export type Comment = z.infer<typeof commentSchema>;

/** The hidden marker an issue about `job` carries: the job's name, JSON-quoted. */
export function jobMarker(job: string): string {
  return `<!-- nightly-failure job=${JSON.stringify(job)} -->`;
}

/** The hidden marker a comment about run `run` carries, so a re-run of it edits that comment. */
export function runMarker(run: number): string {
  return `<!-- nightly-run id=${run} -->`;
}

/** The jobs to report: failed, timed out or cancelled, and {@link CI_PASSED} only when alone. */
export function failedJobs(jobs: readonly Job[]): Job[] {
  const failed = jobs.filter(
    (job) => job.conclusion !== null && REPORTED.has(job.conclusion) && job.name !== REPORT,
  );
  const others = failed.filter((job) => job.name !== CI_PASSED);
  return others.length > 0 ? others : failed;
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
    const listed = /^\s+(\[[^\]]+\] › .+?)\s*$/.exec(line);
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

/** The day `at` (an ISO time) falls on, in UTC: "8 Dec 2026". */
function day(at: string): string {
  return new Date(at).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** A nightly run on `main`, as {@link NIGHTS_JQ} gives it. */
const nightSchema = z.object({
  id: z.number().int().positive(),
  head_sha: commitSha,
  created_at: z.string(),
});
type Night = z.infer<typeof nightSchema>;

const NIGHTS_JQ = ".workflow_runs[] | {id, head_sha, created_at}";

/** What was merged since `job` last passed at night: `undefined` when no pass was found. */
export type Merged =
  | { readonly since: Night; readonly total: number; readonly titles: readonly string[] }
  | undefined;

const comparedSchema = z.object({
  total: z.number().int().nonnegative(),
  titles: z.array(z.string()),
});

/**
 * Finds what was merged since each job last passed in one of the {@link NIGHTS} nightly runs before
 * `run`, reading each night's jobs once.
 */
export function mergesSince(runId: number, run: Run, gh: Gh): (job: string) => Merged {
  let nights: Night[] | undefined;
  const passedIn = new Map<number, ReadonlySet<string>>();
  return (job) => {
    nights ??= ghLines(nightSchema, gh, [
      "api",
      `${REPO}/actions/workflows/ci.yml/runs?event=schedule&branch=main&per_page=${NIGHTS + 1}&created=${encodeURIComponent(`<=${run.created_at}`)}`,
      ...["--jq", NIGHTS_JQ],
    ])
      .filter((night) => night.id !== runId)
      .slice(0, NIGHTS);
    const since = nights.find((night) => {
      let passed = passedIn.get(night.id);
      if (passed === undefined) {
        const jobs = ghLines(jobSchema, gh, [
          ...["api", `${REPO}/actions/runs/${night.id}/jobs?per_page=100`, "--paginate"],
          ...["--jq", JOB_JQ],
        ]);
        passed = new Set(jobs.filter((each) => each.conclusion === "success").map((j) => j.name));
        passedIn.set(night.id, passed);
      }
      return passed.has(job);
    });
    if (since === undefined) return undefined;
    const compared = comparedSchema.parse(
      JSON.parse(
        gh([
          ...["api", `${REPO}/compare/${since.head_sha}...${run.head_sha}`, "--jq"],
          '{total: .total_commits, titles: [.commits[].commit.message | split("\n")[0]]}',
        ]),
      ),
    );
    return { since, ...compared };
  };
}

/** The comment's lines on what was merged since the job last passed. */
function mergedLines(merged: Merged | "unread"): string[] {
  if (merged === "unread") {
    return ["", "GitHub couldn't be read for what was merged since it last passed."];
  }
  if (merged === undefined) {
    return [
      "",
      `It passed in none of the last ${NIGHTS} nightly runs, so any merge may be behind it.`,
    ];
  }
  const { since, total, titles } = merged;
  const from = `the night of ${day(since.created_at)} (${since.head_sha.slice(0, 9)})`;
  if (total === 0) return ["", `Nothing has been merged since it last passed, on ${from}.`];
  // GitHub gives them oldest first: the newest are kept.
  const shown = titles.slice(-MAX_MERGES);
  const lines = ["", `Merged since it last passed, on ${from}: ${total}.`];
  for (const title of shown) lines.push(`- ${plainTitle(title)}`);
  if (total > shown.length) lines.push(`- and ${total - shown.length} before them`);
  return lines;
}

/** The comment for `job`'s failure in `run`, attempt `attempt`, with the tests its log named. */
export function runComment(input: {
  readonly runId: number;
  readonly attempt: number;
  readonly run: Run;
  readonly job: Job;
  readonly tests: readonly string[];
  /** What was merged since the job last passed, or that GitHub couldn't say. */
  readonly merged: Merged | "unread";
}): string {
  const { runId, attempt, run, job, tests, merged } = input;
  const how = job.conclusion === "failure" ? "failed" : `ended ${job.conclusion ?? ""}`.trim();
  const lines = [
    runMarker(runId),
    `\`${job.name}\` ${how} in the nightly run on \`main\` of ${day(run.created_at)}, attempt ${attempt}: [run ${runId}](${run.html_url}), [the job](${job.url}), at ${run.head_sha.slice(0, 9)}.`,
  ];
  if (tests.length > 0) {
    lines.push("", "Its log names these failed tests:");
    for (const test of tests.slice(0, MAX_TESTS)) lines.push(`- \`${test.replaceAll("`", "'")}\``);
    if (tests.length > MAX_TESTS) lines.push(`- and ${tests.length - MAX_TESTS} more`);
  } else {
    lines.push("", "Its log names no failed test: read the job's log for what stopped it.");
  }
  lines.push(...mergedLines(merged));
  return lines.join("\n");
}

/** The title of the issue opened for `job`. */
export function issueTitle(job: string): string {
  return `ci: ${job} failed in the nightly run on main`;
}

/** The body of the issue opened for `job`, in the shape CLAUDE.md asks of a bug. */
export function issueBody(job: string): string {
  return [
    jobMarker(job),
    "**Phase:** for the coordinator to place",
    "**Estimate:** 0.5 day(s)",
    "**Planned:** for the coordinator to place",
    "**Cause:** unknown. An investigation comes first, time-boxed to half a day, as it fails only in CI: it ends in the cause and a real estimate here, or in what was ruled out.",
    "**Refs:** #2215 (this report)",
    "",
    "## What happens",
    "",
    `\`${job}\` failed in the nightly CI run on \`main\`. The runs it failed in are the comments below: one for each night it fails again, from \`report-nightly\` in \`ci.yml\`.`,
    "",
    "## To do",
    "",
    "1. Find the cause in the job's log and, for a test, its report or trace.",
    "2. Fix it. A flaky test is quarantined within 24 hours, and fixed or deleted within a week: `test.fixme` with this issue's number for a Playwright test, `it.skip`/`it.skipIf` under a `// Quarantined … (#N)` comment naming this issue for a Vitest one, or its entry in `QUARANTINED_SCREENSHOTS` for a story's screenshot.",
    "",
    "## Acceptance criteria",
    "",
    "- The cause, or what was ruled out, is written here.",
    "- The nightly run passes this job again.",
  ].join("\n");
}

/** What to do for one failed job: comment on an issue, edit a comment, or open an issue. */
export type Action =
  | { readonly kind: "comment"; readonly issue: number; readonly body: string }
  | {
      readonly kind: "edit";
      readonly issue: number;
      readonly comment: number;
      readonly body: string;
    }
  | {
      readonly kind: "open";
      readonly title: string;
      readonly body: string;
      readonly comment: string;
    };

/**
 * What to do for `job`: with an open issue for it, comment on it, or edit the comment this run
 * already has there; with none, open one and comment the run on it.
 */
export function actionFor(input: {
  readonly job: Job;
  readonly runId: number;
  readonly body: string;
  readonly issues: readonly Issue[];
  readonly commentsOf: (issue: number) => readonly Comment[];
}): Action {
  const { job, runId, body, issues, commentsOf } = input;
  const issue = issues.find((open) => open.body.includes(jobMarker(job.name)));
  if (issue === undefined) {
    return { kind: "open", title: issueTitle(job.name), body: issueBody(job.name), comment: body };
  }
  const earlier = commentsOf(issue.number).find((comment) =>
    comment.body.startsWith(runMarker(runId)),
  );
  return earlier === undefined
    ? { kind: "comment", issue: issue.number, body }
    : { kind: "edit", issue: issue.number, comment: earlier.id, body };
}

/** What `gh` prints for `args`, one JSON value a line, each a `schema`. */
function ghLines<T extends z.ZodType>(schema: T, gh: Gh, args: readonly string[]): z.infer<T>[] {
  return gh(args)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => schema.parse(JSON.parse(line)));
}

const REPO = "repos/{owner}/{repo}";

/** Job `id`'s log, or "" when GitHub has none or won't give it (a job cancelled before it started). */
export function jobLog(id: number, gh: Gh): string {
  try {
    return gh(logArgs(id));
  } catch {
    return "";
  }
}

/**
 * Reads the run's jobs and the open `found-by/ci` issues, then comments, edits and opens issues
 * (or, on a dry run, only says so). Gives what it did, line by line. A read or change GitHub
 * refuses for one job is reported as a warning and the rest go on.
 */
export function reportNightlyFailures(
  options: { readonly runId: number; readonly attempt: number; readonly dryRun: boolean },
  gh: Gh = realGh,
): string[] {
  const { runId, attempt, dryRun } = options;
  const run = runSchema.parse(JSON.parse(gh(["api", `${REPO}/actions/runs/${runId}`])));
  const jobs = ghLines(jobSchema, gh, [
    ...["api", `${REPO}/actions/runs/${runId}/attempts/${attempt}/jobs`, "--paginate"],
    ...["--jq", JOB_JQ],
  ]);
  const failed = failedJobs(jobs);
  if (failed.length === 0) return [`No job failed in run ${runId}, attempt ${attempt}.`];
  const issues = ghLines(issueSchema, gh, [
    ...["issue", "list", "--label", "found-by/ci", "--state", "open", "--limit", "500"],
    ...["--json", "number,body", "--jq", ".[] | {number, body}"],
  ]);
  const comments = new Map<number, Comment[]>();
  const commentsOf = (issue: number): Comment[] => {
    let found = comments.get(issue);
    if (found === undefined) {
      found = ghLines(commentSchema, gh, [
        ...["api", `${REPO}/issues/${issue}/comments`, "--paginate"],
        ...["--jq", '.[] | select(.user.login == "github-actions[bot]") | {id, body}'],
      ]);
      comments.set(issue, found);
    }
    return found;
  };

  const lines: string[] = [];
  /** Runs `args`, or on a dry run says it would; `what` says what it does. Gives what it printed. */
  const act = (what: string, args: readonly string[]): string | undefined => {
    if (dryRun) {
      lines.push(`Would ${what}.`);
      return "";
    }
    try {
      const out = gh(args);
      lines.push(`Done: ${what}.`);
      return out;
    } catch (error) {
      lines.push(`::warning::Couldn't ${what}: ${firstLine(error)}`);
      return undefined;
    }
  };
  const since = mergesSince(runId, run, gh);
  /** What was merged since `job` last passed: a failed read is said in the comment, no more. */
  const mergedFor = (job: Job): Merged | "unread" => {
    try {
      return since(job.name);
    } catch {
      return "unread";
    }
  };
  /** Comments on, edits or opens `job`'s issue. */
  const report = (job: Job): void => {
    const tests = failedTests(jobLog(job.id, gh));
    const body = runComment({ runId, attempt, run, job, tests, merged: mergedFor(job) });
    const action = actionFor({ job, runId, body, issues, commentsOf });
    if (action.kind === "comment") {
      act(`comment on #${action.issue} that ${job.name} failed`, [
        ...["api", "-X", "POST", `${REPO}/issues/${action.issue}/comments`, "-f", `body=${body}`],
      ]);
    } else if (action.kind === "edit") {
      const path = `${REPO}/issues/comments/${action.comment}`;
      act(`update #${action.issue}'s comment on run ${runId} for ${job.name}`, [
        ...["api", "-X", "PATCH", path, "-f", `body=${body}`],
      ]);
    } else {
      const out = act(`open an issue for ${job.name}`, [
        ...["api", "-X", "POST", `${REPO}/issues`, "-f", `title=${action.title}`],
        ...["-f", `body=${action.body}`, ...LABELS.flatMap((label) => ["-f", `labels[]=${label}`])],
        ...["--jq", ".number"],
      ]);
      const number = out === undefined || dryRun ? undefined : Number(out.trim());
      if (dryRun) lines.push(`Would comment on the new issue that ${job.name} failed.`);
      if (number !== undefined && Number.isInteger(number) && number > 0) {
        act(`comment on #${number} that ${job.name} failed`, [
          ...["api", "-X", "POST", `${REPO}/issues/${number}/comments`, "-f", `body=${body}`],
        ]);
        // A later job of the same name, in another attempt, finds it.
        issues.push({ number, body: action.body });
      }
    }
  };
  for (const job of failed) {
    // A read GitHub refuses for one job (its issue's comments) leaves the others to report.
    try {
      report(job);
    } catch (error) {
      lines.push(`::warning::Couldn't report ${job.name}: ${firstLine(error)}`);
    }
  }
  return lines;
}

/** An error's first line, for a warning. */
function firstLine(error: unknown): string {
  return error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error);
}

/** What the command line asks for, or what's wrong. */
export function parseArgs(
  args: readonly string[],
):
  | { readonly runId: number; readonly attempt: number; readonly dryRun: boolean }
  | { readonly error: string } {
  const usage =
    "Usage: node tools/src/report-nightly-failures.ts --run <id> [--attempt <n>] [--dry-run]";
  try {
    const { values } = parseNodeArgs({
      args: [...args],
      options: {
        run: { type: "string" },
        attempt: { type: "string" },
        "dry-run": { type: "boolean" },
      },
      strict: true,
    });
    const id = z.coerce.number().int().positive();
    return {
      runId: id.parse(values.run),
      attempt: id.parse(values.attempt ?? "1"),
      dryRun: values["dry-run"] === true,
    };
  } catch {
    return { error: usage };
  }
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  if ("error" in args) {
    console.error(args.error);
    process.exitCode = 2;
  } else {
    try {
      for (const line of reportNightlyFailures(args)) console.log(line);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  }
}
