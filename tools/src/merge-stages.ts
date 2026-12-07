// How long the pull requests merged in a window spent in each stage between ready and merged
// (#2133), for the weekly look back (docs/weekly-look-back.md), from GitHub's records:
// - **ready → green:** from the last "ready for review" (or the opening, for a PR opened ready)
//   to the first green "CI passed" after it, on any head;
// - **green → armed:** to the last time auto-merge was turned on before the merge (the merge
//   review's wait). A PR armed before it was green counts 0 here;
// - **armed → merged:** from that to the merge (the queue's wait, and CI's on an updated head);
// - **ready → merged,** all of it.
// Each stage gets its median and 75th percentile, in minutes. Code PRs only: a docs-only PR (by
// ci.yml's `changes` rule) is counted and left out. A PR merged without auto-merge is counted
// apart, in the first and last stages only.
//
// Usage (the root "merge-stages" script):
//   pnpm merge-stages --since <date> [--until <date>] [--max-calls <n>]
//   --since <date>   the first day (UTC) of the merges to read, as YYYY-MM-DD
//   --until <date>   the last day (UTC), included; today by default
//   --max-calls <n>  the most GitHub API calls it may make, 300 by default
// It runs GitHub's CLI (`gh`) with access to the repository: `GH_REPO`, or the checkout's remote.
// It reads, for each PR, one GraphQL query: its files, its timeline's ready, draft and auto-merge
// events, and its last 50 commits' "CI passed" runs. A query costs about 4 of the hour's 5,000
// GraphQL points, which every session here shares, so it stops before its first query unless the
// window's would leave 1,000. It prints Markdown that can go in the look back as it is.
//
// This file has no relative imports so Node can run it directly with type stripping.

import { parseArgs } from "node:util";
import { BudgetSpent, checkReserve, counted, pooled, wouldPass } from "@webforge/tools/lib/ci-runs";
import { type GhAsync, ghAsync } from "@webforge/tools/lib/gh";
import { messageOf } from "@webforge/tools/lib/run";
import { spread } from "@webforge/tools/lib/stats";
import { z } from "zod";

/** The GitHub API calls it may make, by default. */
export const MAX_CALLS = 300;

/** The most PRs a window may hold: `gh pr list`'s search gives at most 1,000. */
export const PR_LIMIT = 500;

/** A docs-only PR's files, by the rule of ci.yml's `changes` job (and merge-queue.ts's). */
const DOCS_FILE = /^(docs|spec|research)\/|\.md$/;

/**
 * What {@link QUERY} costs of the hour's 5,000 GraphQL points, shared by every session here (`gh
 * pr` commands use them): its last 50 commits, 6 check suites each (a commit has 5 at most:
 * CI, the Merge queue, Awaiting merge review…). Measured with `rateLimit { cost }`.
 */
export const QUERY_POINTS = 4;

/** The GraphQL points a run leaves for every other session. */
export const POINTS_RESERVE = 1000;

/** What to do when the budget would be passed. */
const ADVICE = "give a shorter window, or more --max-calls";

const time = z.iso.datetime();

/** One PR's records, as {@link QUERY} gives them. */
const pullSchema = z.object({
  number: z.number().int().positive(),
  createdAt: time,
  mergedAt: time,
  files: z.object({
    totalCount: z.number().int().nonnegative(),
    nodes: z.array(z.object({ path: z.string() })),
  }),
  timelineItems: z.object({
    nodes: z.array(z.object({ __typename: z.string(), createdAt: time })),
  }),
  commits: z.object({
    nodes: z.array(
      z.object({
        commit: z.object({
          checkSuites: z.object({
            nodes: z.array(
              z.object({
                checkRuns: z.object({
                  nodes: z.array(
                    z.object({ conclusion: z.string().nullable(), completedAt: time.nullable() }),
                  ),
                }),
              }),
            ),
          }),
        }),
      }),
    ),
  }),
});

/** A merged PR's records. */
export type Pull = z.infer<typeof pullSchema>;

/** The GraphQL query for one PR's records. */
export const QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      number
      createdAt
      mergedAt
      files(first: 100) { totalCount nodes { path } }
      timelineItems(last: 100, itemTypes: [READY_FOR_REVIEW_EVENT, CONVERT_TO_DRAFT_EVENT, AUTO_MERGE_ENABLED_EVENT, AUTO_SQUASH_ENABLED_EVENT]) {
        nodes {
          __typename
          ... on ReadyForReviewEvent { createdAt }
          ... on ConvertToDraftEvent { createdAt }
          ... on AutoMergeEnabledEvent { createdAt }
          ... on AutoSquashEnabledEvent { createdAt }
        }
      }
      commits(last: 50) {
        nodes {
          commit {
            checkSuites(first: 6) {
              nodes {
                checkRuns(first: 5, filterBy: { checkName: "CI passed" }) {
                  nodes { conclusion completedAt }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

/** A PR's stages, in minutes: `undefined` where it has no such stage. */
export interface Stages {
  readonly number: number;
  readonly readyToGreen?: number | undefined;
  readonly greenToArmed?: number | undefined;
  readonly armedToMerged?: number | undefined;
  readonly readyToMerged: number;
  /** Whether it merged with auto-merge on. */
  readonly armed: boolean;
  /** Whether auto-merge went on before "CI passed" was green. */
  readonly armedBeforeGreen: boolean;
}

const minutesBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000;

/** The latest of `times` at or before `limit`, if any. */
function lastBy(times: readonly string[], limit: string): string | undefined {
  return times
    .filter((at) => at <= limit)
    .toSorted()
    .at(-1);
}

/** Whether a PR changes docs only ({@link DOCS_FILE}): one with over 100 files never does. */
export function docsOnly(pull: Pull): boolean {
  return (
    pull.files.totalCount <= pull.files.nodes.length &&
    pull.files.nodes.every((file) => DOCS_FILE.test(file.path))
  );
}

/** A merged PR's {@link Stages} (see the file's header). */
export function stagesOf(pull: Pull): Stages {
  const events = pull.timelineItems.nodes;
  const at = (...types: string[]) =>
    events.filter((event) => types.includes(event.__typename)).map((event) => event.createdAt);
  const ready = lastBy(at("ReadyForReviewEvent"), pull.mergedAt) ?? pull.createdAt;
  const green = pull.commits.nodes
    .flatMap((node) => node.commit.checkSuites.nodes)
    .flatMap((suite) => suite.checkRuns.nodes)
    .filter((run) => run.conclusion === "SUCCESS" && run.completedAt !== null)
    .map((run) => run.completedAt ?? "")
    .filter((done) => done >= ready && done <= pull.mergedAt)
    .toSorted()[0];
  const armed = lastBy(at("AutoMergeEnabledEvent", "AutoSquashEnabledEvent"), pull.mergedAt);
  const armedBeforeGreen = armed !== undefined && green !== undefined && armed < green;
  return {
    number: pull.number,
    readyToGreen: green === undefined ? undefined : minutesBetween(ready, green),
    greenToArmed:
      armed === undefined || green === undefined
        ? undefined
        : Math.max(0, minutesBetween(green, armed)),
    armedToMerged: armed === undefined ? undefined : minutesBetween(armed, pull.mergedAt),
    readyToMerged: minutesBetween(ready, pull.mergedAt),
    armed: armed !== undefined,
    armedBeforeGreen,
  };
}

/** Minutes, as the report shows them: "42 min", or "3 h 05 min". */
export function shownMinutes(minutes: number): string {
  const whole = Math.round(minutes);
  if (whole < 60) return `${whole} min`;
  return `${Math.floor(whole / 60)} h ${String(whole % 60).padStart(2, "0")} min`;
}

/** The report's Markdown for the code PRs' `stages`, from `since` to `until`. */
export function report(
  stages: readonly Stages[],
  window: { readonly since: string; readonly until: string; readonly docsOnly: number },
): string {
  const { since, until } = window;
  const row = (name: string, values: readonly (number | undefined)[]) => {
    const known = values.filter((value) => value !== undefined);
    const { median, p75 } = spread(known);
    return known.length === 0
      ? `| ${name} | 0 | – | – |`
      : `| ${name} | ${known.length} | ${shownMinutes(median)} | ${shownMinutes(p75)} |`;
  };
  const unarmed = stages.filter((each) => !each.armed).length;
  const early = stages.filter((each) => each.armedBeforeGreen).length;
  return [
    `Merge stages of the ${stages.length} code pull requests merged into main from ${since} to ${until} (UTC), from \`pnpm merge-stages\`; ${window.docsOnly} docs-only ones left out:`,
    "",
    "| Stage | PRs | Median | p75 |",
    "| --- | --- | --- | --- |",
    row(
      'Ready → first green "CI passed"',
      stages.map((each) => each.readyToGreen),
    ),
    row(
      "Green → auto-merge on",
      stages.map((each) => each.greenToArmed),
    ),
    row(
      "Auto-merge on → merged",
      stages.map((each) => each.armedToMerged),
    ),
    row(
      "Ready → merged",
      stages.map((each) => each.readyToMerged),
    ),
    "",
    `${unarmed} merged without auto-merge, counted in the first and last rows only. ${early} had auto-merge turned on before "CI passed" was green: 0 in the second row.`,
    "",
  ].join("\n");
}

/** What {@link main} runs with: the real `gh` and printing unless a test gives others. */
export type MainOptions = {
  readonly gh?: GhAsync;
  readonly pause?: (ms: number) => Promise<unknown>;
  readonly print?: (line: string) => void;
  readonly today?: () => string;
};

/** Reads and prints the report for the arguments `argv`. */
export async function main(argv: readonly string[], options: MainOptions = {}): Promise<void> {
  const print = options.print ?? console.log;
  const { values } = parseArgs({
    args: [...argv],
    options: {
      since: { type: "string" },
      until: { type: "string" },
      "max-calls": { type: "string" },
    },
  });
  const date = (option: string) =>
    z
      .string({ error: `${option} <date> is needed, as YYYY-MM-DD` })
      .regex(/^\d{4}-\d{2}-\d{2}$/, { error: `${option} is a date, as YYYY-MM-DD` });
  const since = date("--since").parse(values.since);
  const today = options.today ?? (() => new Date().toISOString().slice(0, 10));
  const until = date("--until").parse(values.until ?? today());
  const budget = z.coerce
    .number({ error: "--max-calls is a number of calls" })
    .int()
    .positive()
    .parse(values["max-calls"] ?? MAX_CALLS);
  const gh = options.gh ?? ghAsync;
  await checkReserve(gh, budget);
  const spent = counted(gh, budget, options.pause);
  const listed = z
    .array(z.object({ number: z.number().int().positive() }))
    .parse(
      JSON.parse(
        await spent.call([
          ...["pr", "list", "--state", "merged", "--base", "main", "--limit", String(PR_LIMIT)],
          ...["--search", `merged:${since}..${until}`, "--json", "number"],
        ]),
      ),
    );
  if (listed.length >= PR_LIMIT) {
    throw new Error(`The window holds ${PR_LIMIT} or more pull requests: give a shorter one.`);
  }
  wouldPass(spent, listed.length, budget, `Reading ${listed.length} pull requests`, ADVICE);
  // GraphQL has its own hour's points, which a week's queries could otherwise spend.
  const [points = 0, reset = 0] = (
    await spent.call([
      ...["api", "rate_limit", "--jq"],
      ".resources.graphql.remaining, .resources.graphql.reset",
    ])
  )
    .trim()
    .split(/\s+/)
    .map(Number);
  const cost = listed.length * QUERY_POINTS;
  if (points < cost + POINTS_RESERVE) {
    throw new BudgetSpent(
      `${points} of the hour's GraphQL points are left, shared by every session here: ${listed.length} pull requests take about ${cost}, which would leave fewer than ${POINTS_RESERVE}. Wait until ${new Date(reset * 1000).toISOString()}, or give a shorter window.`,
    );
  }
  // Four at a time: GitHub's secondary limit refuses GraphQL that comes too fast.
  const pulls = await pooled(listed, 4, async ({ number }) =>
    pullSchema.parse(
      z
        .object({ data: z.object({ repository: z.object({ pullRequest: z.unknown() }) }) })
        .parse(
          JSON.parse(
            await spent.call([
              ...["api", "graphql", "-F", "owner={owner}", "-F", "name={repo}"],
              ...["-F", `number=${number}`, "-f", `query=${QUERY}`],
            ]),
          ),
        ).data.repository.pullRequest,
    ),
  );
  const code = pulls.filter((each) => !docsOnly(each));
  print(report(code.map(stagesOf), { since, until, docsOnly: pulls.length - code.length }));
  print(`Read in ${spent.used()} GitHub API calls.`);
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(messageOf(error));
    process.exitCode = 1;
  });
}
