// A pull request's CI run on a commit, for the merge queue (`.github/workflows/merge-queue.yml`,
// both jobs): the one place it's looked up (#1878).
//
// GitHub leaves a run held for approval out of every filtered query: by commit (`head_sha`), by
// branch, by event, by status and by check suite. The queue updates a branch as a bot, so GitHub
// holds the CI run that starts, and the queue must find it to approve it: when the commit's own
// lookup finds nothing, this reads ci.yml's runs with no filter, newest first, a page at a time,
// back to the commit's date, and matches the commit there. If even that finds none while the
// commit's GitHub Actions check suite says a run waits for approval, the run is `HELD`: the queue
// can't approve what it can't find, and says so.
//
// Usage: node tools/src/ci-of.ts [--wait] <commit>
//   --wait  looks again every 2 s, up to 30 times, while there's no run or it's HELD: a run looked
//           for seconds after a push may not show yet (#1881)
//   prints "<run id> <state> <created>": the state is NONE, WAITING (held for approval, with the
//   run's id), HELD (held, run not found: id 0), RUNNING, SUCCESS or the failure's conclusion
//   (FAILURE, TIMED_OUT…), and created is when GitHub started the run ("-" with none). Exits 1,
//   printing the reason, when GitHub can't be read.
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { execFileSync } from "node:child_process";
import { z } from "zod";

/** Runs GitHub's CLI with `args` and gives what it printed. */
export type Gh = (args: readonly string[]) => string;

/** A CI run's state, as the merge queue reads it. */
export type CiState = { readonly id: number; readonly state: string; readonly created?: string };

/** The most pages of 100 runs read back to the commit's date: a held run is minutes old. */
export const MAX_PAGES = 10;

const sha = z.string().regex(/^[0-9a-f]{40}$/);

const listedRunSchema = z.object({
  databaseId: z.number().int(),
  status: z.string(),
  conclusion: z.string(),
  createdAt: z.string(),
});

const apiRunSchema = z.object({
  id: z.number().int(),
  head_sha: z.string(),
  event: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  created_at: z.string(),
});

/** What a run keeps of ci.yml's unfiltered list: a page of 100 whole runs is over 1 MB. */
const RUN_FIELDS = ".workflow_runs | map({id, head_sha, event, status, conclusion, created_at})";

const checkSuitesSchema = z.object({
  check_suites: z.array(
    z.object({
      app: z.object({ slug: z.string() }).nullable(),
      conclusion: z.string().nullable(),
    }),
  ),
});

/** A run's state from its status and conclusion. */
function stateOf(id: number, status: string, conclusion: string, created: string): CiState {
  if (conclusion === "action_required") return { id, state: "WAITING", created };
  if (status !== "completed") return { id, state: "RUNNING", created };
  return { id, state: conclusion.toUpperCase(), created };
}

/** When `commit` was committed, in ms: how far back {@link fromUnfiltered} reads. */
function commitDate(commit: string, gh: Gh): number {
  return Date.parse(
    gh(["api", `repos/{owner}/{repo}/commits/${commit}`, "--jq", ".commit.committer.date"]).trim(),
  );
}

/**
 * The latest pull-request run on `commit` that ci.yml's unfiltered runs list, newest first, read
 * back to `since`, the commit's date.
 */
function fromUnfiltered(commit: string, gh: Gh, since: number): CiState | undefined {
  for (let page = 1; page <= MAX_PAGES; page++) {
    const runs = z
      .array(apiRunSchema)
      .parse(
        JSON.parse(
          gh([
            ...[
              "api",
              `repos/{owner}/{repo}/actions/workflows/ci.yml/runs?per_page=100&page=${page}`,
            ],
            ...["--jq", RUN_FIELDS],
          ]),
        ),
      );
    const found = runs
      .filter((run) => run.head_sha === commit && run.event === "pull_request")
      .toSorted((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (found !== undefined) {
      return stateOf(found.id, found.status, found.conclusion ?? "", found.created_at);
    }
    // Newest first: a page that reaches back past the commit holds every run made from it.
    const oldest = runs.at(-1);
    if (oldest === undefined || Date.parse(oldest.created_at) < since) return undefined;
  }
  return undefined;
}

/** Whether `commit`'s GitHub Actions check suite says a run waits for approval. */
function heldBySuite(commit: string, gh: Gh): boolean {
  const { check_suites: suites } = checkSuitesSchema.parse(
    JSON.parse(gh(["api", `repos/{owner}/{repo}/commits/${commit}/check-suites`])),
  );
  return suites.some(
    (suite) => suite.app?.slug === "github-actions" && suite.conclusion === "action_required",
  );
}

/** The latest pull-request CI run on `commit` that its own lookup lists: never a held one. */
function listedRun(commit: string, gh: Gh): CiState | undefined {
  const listed = z
    .array(listedRunSchema)
    .parse(
      JSON.parse(
        gh([
          ...["run", "list", "--workflow", "ci.yml", "--commit", sha.parse(commit)],
          ...["--event", "pull_request", "--json", "databaseId,status,conclusion,createdAt"],
        ]),
      ),
    )
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return listed === undefined
    ? undefined
    : stateOf(listed.databaseId, listed.status, listed.conclusion, listed.createdAt);
}

/** What the unfiltered runs and the check suite say of a run the commit's lookup doesn't list. */
function unlistedRun(commit: string, gh: Gh, since: number): CiState {
  return (
    fromUnfiltered(commit, gh, since) ??
    (heldBySuite(commit, gh) ? { id: 0, state: "HELD" } : { id: 0, state: "NONE" })
  );
}

/** The latest pull-request CI run on `commit` (see the file's header). Throws if GitHub can't be read. */
export function ciOf(commit: string, gh: Gh): CiState {
  return listedRun(commit, gh) ?? unlistedRun(commit, gh, commitDate(commit, gh));
}

/**
 * How {@link waitForRun} looks: up to `tries` times, `pauseMs` apart, and past the commit's own
 * lookup (to the unfiltered runs and the check suite) on every `deepEvery`th look and the last.
 */
export const WAIT = { tries: 30, pauseMs: 2000, deepEvery: 3 } as const;

/**
 * {@link ciOf} until the run shows (#1881): looked for seconds after a push, a run isn't there yet
 * (`NONE`), or its check suite says it's held before GitHub's run list shows it (`HELD`). Gives
 * the first other state, or the last look's after {@link WAIT}'s tries.
 *
 * Each look reads the commit's own runs, one call. The unfiltered runs and the check suite, a call
 * or more each, are read on every {@link WAIT}'s `deepEvery`th look and the last, and the commit's
 * date once: about 50 calls over the minute rather than 120, of the job token's 1,000 an hour.
 */
export function waitForRun(
  commit: string,
  gh: Gh,
  pause: (ms: number) => void,
  tries: number = WAIT.tries,
): CiState {
  let since: number | undefined;
  let found: CiState = { id: 0, state: "NONE" };
  for (let look = 0; look < tries; look++) {
    if (look > 0) pause(WAIT.pauseMs);
    const listed = listedRun(commit, gh);
    if (listed !== undefined) return listed;
    if (look % WAIT.deepEvery === 0 || look === tries - 1) {
      since ??= commitDate(commit, gh);
      found = unlistedRun(commit, gh, since);
      if (found.state !== "NONE" && found.state !== "HELD") return found;
    }
  }
  return found;
}

/** Waits `ms` on this thread: the command line has nothing else to do meanwhile. */
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The line the workflow reads: "<run id> <state> <created>". */
export function line({ id, state, created }: CiState): string {
  return `${id} ${state} ${created ?? "-"}`;
}

/** {@link Gh} on the real `gh`, which fails on a failing command. */
const realGh: Gh = (args) =>
  execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  });

if (import.meta.main) {
  try {
    const [first = "", second = ""] = process.argv.slice(2);
    const found = first === "--wait" ? waitForRun(second, realGh, sleep) : ciOf(first, realGh);
    console.log(line(found));
  } catch (error) {
    console.error(
      error instanceof z.ZodError
        ? z.prettifyError(error)
        : error instanceof Error
          ? error.message
          : error,
    );
    process.exitCode = 1;
  }
}
