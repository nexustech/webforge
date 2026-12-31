// Whether a release's commit has had a full CI run, on every system and with every nightly-only
// job, that passed (#2910; docs/releasing.md). release.yml asks before it builds an installer.
//
// Such a run's "CI passed" succeeded, which says every job it needed did (ci-passed.ts), and so did
// its {@link FULL_JOB}, which only a full run has. Only the conclusion `success` counts, as GitHub
// shows a skipped job as a check too, one it often counts as passing.
// It counts on the commit itself (a nightly run, or "Run workflow"), or on the last head of the
// pull request that was merged as it, when both hold the same files: the release pull request's own
// run is a full one, and `main` takes it only up to date and squashed.
//
// Usage: node tools/src/full-pass.ts <commit> [<tag>]
//   prints where the pass is, or exits 1 saying there's none and how to get one
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { appendFileSync } from "node:fs";
import { commitSha, type Gh, gh as realGh } from "@webforge/tools/lib/gh";
import { messageOf } from "@webforge/tools/lib/run";
import { z } from "zod";

/**
 * The check every run of ci.yml ends with, but one of a part alone (`only=quick`, `screenshots` or
 * `macos`).
 */
export const CI_PASSED = "CI passed";

/** The job only a full run has: nightly, "Run workflow" and the release pull request's. */
export const FULL_JOB = "Performance (windows-latest)";

const CI = ".github/workflows/ci.yml";
const REPO = "repos/{owner}/{repo}";

const checksSchema = z.array(
  z.object({
    conclusion: z.string().nullable(),
    app: z.string().nullable(),
    details_url: z.string().nullable(),
  }),
);

const runSchema = z.object({ path: z.string(), head_sha: commitSha });

const pullsSchema = z.array(
  z.object({
    number: z.number().int().positive(),
    head: commitSha,
    merged_at: z.string().nullable(),
    merge_commit_sha: z.string().nullable(),
  }),
);

function read<T extends z.ZodType>(schema: T, gh: Gh, path: string, jq: string): z.infer<T> {
  return schema.parse(JSON.parse(gh(["api", `${REPO}/${path}`, "--jq", jq])));
}

/** Whether run `id`'s {@link FULL_JOB} ran and passed. */
function ranFull(id: string, gh: Gh): boolean {
  const path = `${REPO}/actions/runs/${id}/jobs?per_page=100`;
  const jq = ".jobs[] | [.name, .conclusion] | @tsv";
  const jobs = gh(["api", path, "--paginate", "--jq", jq]);
  return jobs.split("\n").some((line) => line.trimEnd() === `${FULL_JOB}\tsuccess`);
}

/** The id of a run of ci.yml that gave `commit` a full pass, if one did. */
function passingRun(commit: string, gh: Gh): string | undefined {
  const checks = read(
    checksSchema,
    gh,
    `commits/${commit}/check-runs?check_name=${encodeURIComponent(CI_PASSED)}&filter=all&per_page=100`,
    "[.check_runs[] | {conclusion, app: .app.slug, details_url}]",
  );
  for (const check of checks) {
    if (check.conclusion !== "success" || check.app !== "github-actions") continue;
    const id = /\/actions\/runs\/(\d+)\//.exec(check.details_url ?? "")?.[1];
    if (id === undefined) continue;
    const run = read(runSchema, gh, `actions/runs/${id}`, "{path, head_sha}");
    if (run.path.split("@")[0] === CI && run.head_sha === commit && ranFull(id, gh)) return id;
  }
  return undefined;
}

/** The tree `commit` holds: the same for two commits with the same files. */
function treeOf(commit: string, gh: Gh): string {
  return commitSha.parse(
    gh(["api", `${REPO}/commits/${commit}`, "--jq", ".commit.tree.sha"]).trim(),
  );
}

/** Where `commit`'s full pass is, in words, or `undefined` when it has none. */
export function fullPass(commit: string, gh: Gh): string | undefined {
  const own = passingRun(commit, gh);
  if (own !== undefined) return `run ${own}, on the commit itself`;
  const pulls = read(
    pullsSchema,
    gh,
    `commits/${commit}/pulls`,
    "[.[] | {number, head: .head.sha, merged_at, merge_commit_sha}]",
  );
  for (const { number, head, merged_at: merged, merge_commit_sha: mergedAs } of pulls) {
    if (merged === null || mergedAs !== commit) continue;
    const run = passingRun(head, gh);
    if (run !== undefined && treeOf(head, gh) === treeOf(commit, gh)) {
      return `run ${run}, on pull request ${number}'s last head, which holds the same files`;
    }
  }
  return undefined;
}

/** What to do about a release with no full pass. */
export function advice(commit: string, ref: string): string {
  return [
    `### ${ref} can't be built: it has had no full pass`,
    "",
    `A release goes out only once a run of every CI job, on Windows, macOS and Linux, has passed on its commit (${commit.slice(0, 9)}). No installer was built.`,
    "",
    `1. Start one: \`gh workflow run ci.yml --ref ${ref}\``,
    `2. Once its "${CI_PASSED}" is green, choose "Re-run failed jobs" on this run.`,
    "",
    "The steps are in docs/releasing.md.",
  ].join("\n");
}

if (import.meta.main) {
  try {
    const commit = commitSha.parse(process.argv[2]);
    const ref = process.argv[3] ?? commit;
    const found = fullPass(commit, realGh);
    if (found === undefined) {
      const text = advice(commit, ref);
      console.log(`::error::${ref} has had no full CI pass: see this run's summary.`);
      console.log(text);
      const file = process.env.GITHUB_STEP_SUMMARY;
      if (file !== undefined && file !== "") appendFileSync(file, `${text}\n`);
      process.exitCode = 1;
    } else {
      console.log(`${ref} has had a full pass: ${found}.`);
    }
  } catch (error) {
    console.error(`::error::${messageOf(error)}`);
    process.exitCode = 1;
  }
}
