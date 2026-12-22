import { readFileSync } from "node:fs";
import type { Gh } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import {
  type CiRun,
  flagAwaitingReview,
  isCandidate,
  LABEL,
  type PullRequest,
  parseArgs,
  passedAt,
  plan,
  section,
  waited,
} from "./awaiting-review.js";

const HEAD = "a".repeat(40);
const NEW_HEAD = "b".repeat(40);
const NOW = new Date("2026-11-29T12:00:00Z");

function pr(number: number, changes: Partial<PullRequest> = {}): PullRequest {
  return {
    number,
    title: `PR ${number}`,
    url: `https://github.com/o/r/pull/${number}`,
    isDraft: false,
    isCrossRepository: false,
    headRefName: `chore/branch-${number}`,
    headRefOid: HEAD,
    autoMergeRequest: null,
    labels: [],
    ...changes,
  };
}

const LABELLED = [{ name: LABEL }];

function run(createdAt: string, status: string, conclusion: string): CiRun {
  return { status, conclusion, createdAt, updatedAt: createdAt.replace(":00:", ":30:") };
}

describe("which pull requests can wait for a merge review", () => {
  it("is a ready PR from this repository with auto-merge off, and not the release PR", () => {
    expect(isCandidate(pr(1))).toBe(true);
    expect(isCandidate(pr(1, { isDraft: true }))).toBe(false);
    expect(isCandidate(pr(1, { isCrossRepository: true }))).toBe(false);
    expect(isCandidate(pr(1, { autoMergeRequest: { enabledAt: "2026-11-29T10:00:00Z" } }))).toBe(
      false,
    );
    expect(isCandidate(pr(1, { headRefName: "release-please--branches--main" }))).toBe(false);
  });
});

describe("when CI passed on a head", () => {
  it("is when its latest pull-request run finished green", () => {
    expect(
      passedAt([
        run("2026-11-29T10:00:00Z", "completed", "failure"),
        run("2026-11-29T11:00:00Z", "completed", "success"),
      ]),
    ).toBe("2026-11-29T11:30:00Z");
  });

  it("is never while the latest runs, is held, or has failed, nor with no run", () => {
    const green = run("2026-11-29T10:00:00Z", "completed", "success");
    expect(passedAt([green, run("2026-11-29T11:00:00Z", "in_progress", "")])).toBeNull();
    expect(passedAt([run("2026-11-29T11:00:00Z", "completed", "action_required")])).toBeNull();
    expect(passedAt([run("2026-11-29T11:00:00Z", "completed", "failure"), green])).toBeNull();
    expect(passedAt([run("2026-11-29T11:00:00Z", "completed", "cancelled")])).toBeNull();
    expect(passedAt([])).toBeNull();
  });
});

describe("the plan", () => {
  const passed = new Map([[1, "2026-11-29T11:00:00Z"]]);

  it("labels a green PR once", () => {
    const first = plan({ open: [pr(1)], labelled: [], passed });
    expect(first).toMatchObject({ add: [1], remove: [] });

    // The next run finds the label, and changes nothing.
    const again = plan({ open: [pr(1, { labels: LABELLED })], labelled: [], passed });
    expect(again).toMatchObject({ add: [], remove: [] });
    expect(again.waiting.map((p) => p.number)).toEqual([1]);
  });

  it("keeps the label, changing nothing, when a new head passes", () => {
    const changes = plan({
      open: [pr(1, { labels: LABELLED, headRefOid: NEW_HEAD })],
      labelled: [1],
      passed,
    });
    expect(changes).toMatchObject({ add: [], remove: [] });
    expect(changes.waiting.map((p) => p.number)).toEqual([1]);
  });

  it("takes the label off once auto-merge is on, it's a draft or its CI runs again", () => {
    const open = [
      pr(1, { labels: LABELLED, autoMergeRequest: {} }),
      pr(2, { labels: LABELLED, isDraft: true }),
      // A new push: its head's CI hasn't passed, so it has no entry in `passed`.
      pr(3, { labels: LABELLED, headRefOid: NEW_HEAD }),
    ];
    const changes = plan({
      open,
      labelled: [],
      passed: new Map([
        [1, "2026-11-29T11:00:00Z"],
        [2, "2026-11-29T11:00:00Z"],
      ]),
    });
    expect(changes).toMatchObject({ add: [], remove: [1, 2, 3], waiting: [] });
  });

  it("takes it off a PR that closed, merged or left main, found by search alone", () => {
    const changes = plan({
      open: [pr(1, { labels: LABELLED })],
      labelled: [7, 1, 5],
      passed,
    });
    expect(changes.add).toEqual([]);
    expect(changes.remove).toEqual([5, 7]);
  });

  it("trusts an open PR's own labels over a search that lags", () => {
    // The search still lists #1 as labelled after its label came off, and not yet #2 as labelled.
    const changes = plan({
      open: [pr(1), pr(2, { labels: LABELLED, isDraft: true })],
      labelled: [1],
      passed,
    });
    expect(changes).toMatchObject({ add: [1], remove: [2] });
  });

  it("lists the waiting PRs longest first", () => {
    const changes = plan({
      open: [pr(1), pr(2), pr(3)],
      labelled: [],
      passed: new Map([
        [1, "2026-11-29T11:00:00Z"],
        [2, "2026-11-29T09:00:00Z"],
        [3, "2026-11-29T09:00:00Z"],
      ]),
    });
    expect(changes.waiting.map((p) => p.number)).toEqual([2, 3, 1]);
  });
});

describe("what it writes", () => {
  it("says how long in hours and minutes", () => {
    expect(waited("2026-11-29T11:59:30Z", NOW)).toBe("0 min");
    expect(waited("2026-11-29T11:15:00Z", NOW)).toBe("45 min");
    expect(waited("2026-11-29T08:55:00Z", NOW)).toBe("3 h 5 min");
    // A clock a little behind GitHub's never gives a negative wait.
    expect(waited("2026-11-29T12:01:00Z", NOW)).toBe("0 min");
  });

  it("lists every waiting PR in the issue's section, with a title that can't break the table", () => {
    const text = section(
      [
        {
          number: 12,
          title: "fix(a|b): @someone's \\ change",
          url: "https://github.com/o/r/pull/12",
          passedAt: "2026-11-29T11:50:00Z",
        },
      ],
      NOW,
    );
    expect(text).toContain("### Green, with auto-merge off");
    expect(text).toContain(
      "| [#12](https://github.com/o/r/pull/12) fix(a b): @​someone's   change | 10 min |",
    );
    expect(section([], NOW)).toContain("\nNone.\n");
  });
});

describe("the command line", () => {
  it("takes --dry-run and --section", () => {
    expect(parseArgs([])).toEqual({ dryRun: false });
    expect(parseArgs(["--dry-run", "--section", "s.md"])).toEqual({
      dryRun: true,
      section: "s.md",
    });
    expect(parseArgs(["--other"])).toHaveProperty("error", expect.stringContaining("Usage"));
    expect(parseArgs(["--section"])).toHaveProperty("error", expect.stringContaining("Usage"));
  });
});

/**
 * A `gh` that answers the reads from `open`, `labelled` and `runs` (by head), fails the writes
 * `failing` matches, and records every other call as a write.
 */
function fakeGh(state: {
  open: PullRequest[];
  labelled?: number[];
  runs?: Record<string, CiRun[]>;
  failing?: RegExp;
}): { gh: Gh; writes: string[] } {
  const writes: string[] = [];
  const gh: Gh = (args) => {
    const line = args.join(" ");
    if (line.startsWith("pr list --base main")) return JSON.stringify(state.open);
    if (line.startsWith("pr list --state all")) {
      return JSON.stringify((state.labelled ?? []).map((number) => ({ number })));
    }
    if (line.startsWith("run list")) {
      const head = args[args.indexOf("--commit") + 1] ?? "";
      return JSON.stringify(state.runs?.[head] ?? []);
    }
    if (state.failing?.test(line)) throw new Error("HTTP 404: Not Found\nmore detail");
    writes.push(line.split("\n")[0] ?? "");
    return "";
  };
  return { gh, writes };
}

describe("flagging the pull requests on GitHub", () => {
  const green = { [HEAD]: [run("2026-11-29T11:00:00Z", "completed", "success")] };

  it("creates the label, labels and takes labels off", () => {
    const { gh, writes } = fakeGh({
      open: [pr(1), pr(2, { isDraft: true, labels: LABELLED }), pr(3, { autoMergeRequest: {} })],
      labelled: [9],
      runs: green,
    });
    const result = flagAwaitingReview({ dryRun: false, now: NOW }, gh);
    expect(writes).toEqual([
      `label create ${LABEL} --color fbca04 --description CI passed, auto-merge off: its merge review, or auto-merge once reviewed --force`,
      `api -X POST repos/{owner}/{repo}/issues/1/labels -f labels[]=${LABEL}`,
      "api -X DELETE repos/{owner}/{repo}/issues/2/labels/awaiting%20merge%20review",
      "api -X DELETE repos/{owner}/{repo}/issues/9/labels/awaiting%20merge%20review",
    ]);
    expect(result.lines).toContain(`Done: label #1 "${LABEL}".`);
    expect(result.lines).toContain("#1 is green with auto-merge off: CI passed 30 min ago.");
    expect(result.section).toContain("| [#1](https://github.com/o/r/pull/1) PR 1 | 30 min |");
  });

  it("labels and lists a green PR without a comment, and unlabels it once armed or closed (#2723)", () => {
    // A comment could wake the PR's session through Auto-fix for nothing: the label and the
    // pinned issue are the signal. No call of any kind reaches a PR's comments.
    const green1 = fakeGh({ open: [pr(1)], runs: green });
    const result = flagAwaitingReview({ dryRun: false, now: NOW }, green1.gh);
    expect(green1.writes.filter((write) => write.includes("/labels"))).toEqual([
      `api -X POST repos/{owner}/{repo}/issues/1/labels -f labels[]=${LABEL}`,
    ]);
    expect(result.section).toContain("| [#1](https://github.com/o/r/pull/1) PR 1 | 30 min |");
    expect(green1.writes.some((write) => write.includes("comments"))).toBe(false);

    // Auto-merge turned on, then the PR closed (found by search alone): the label comes off.
    const armed = fakeGh({
      open: [pr(1, { labels: LABELLED, autoMergeRequest: {} })],
      runs: green,
    });
    flagAwaitingReview({ dryRun: false, now: NOW }, armed.gh);
    const closed = fakeGh({ open: [], labelled: [1], runs: green });
    flagAwaitingReview({ dryRun: false, now: NOW }, closed.gh);
    for (const { writes } of [armed, closed]) {
      expect(writes).toEqual([
        "api -X DELETE repos/{owner}/{repo}/issues/1/labels/awaiting%20merge%20review",
      ]);
    }
  });

  it("changes nothing on a dry run, and says what it would do", () => {
    const { gh, writes } = fakeGh({ open: [pr(1)], labelled: [4], runs: green });
    const result = flagAwaitingReview({ dryRun: true, now: NOW }, gh);
    expect(writes).toEqual([]);
    expect(result.lines).toEqual([
      `Would make sure the label "${LABEL}" exists.`,
      `Would label #1 "${LABEL}".`,
      `Would take "${LABEL}" off #4.`,
      "#1 is green with auto-merge off: CI passed 30 min ago.",
    ]);
  });

  it("changes nothing for a PR already labelled, and says when nothing waits", () => {
    const labelledGreen = fakeGh({ open: [pr(1, { labels: LABELLED })], runs: green });
    expect(flagAwaitingReview({ dryRun: false, now: NOW }, labelledGreen.gh).lines).toEqual([
      "#1 is green with auto-merge off: CI passed 30 min ago.",
    ]);
    expect(labelledGreen.writes).toEqual([]);

    const none = fakeGh({ open: [pr(1)] });
    expect(flagAwaitingReview({ dryRun: false, now: NOW }, none.gh).lines).toEqual([
      "No pull request is green with auto-merge off.",
    ]);
  });

  it("warns of a change GitHub refuses and goes on with the rest", () => {
    const { gh, writes } = fakeGh({
      open: [pr(1)],
      labelled: [4, 5],
      runs: green,
      failing: /issues\/4\/labels/,
    });
    const { lines } = flagAwaitingReview({ dryRun: false, now: NOW }, gh);
    expect(lines).toContain(`::warning::Couldn't take "${LABEL}" off #4: HTTP 404: Not Found`);
    expect(writes.at(-1)).toBe(
      "api -X DELETE repos/{owner}/{repo}/issues/5/labels/awaiting%20merge%20review",
    );
  });

  it("labels nothing if the label can't be made", () => {
    const { gh, writes } = fakeGh({ open: [pr(1)], runs: green, failing: /^label create/ });
    const { lines } = flagAwaitingReview({ dryRun: false, now: NOW }, gh);
    expect(lines[0]).toMatch(/^::warning::Couldn't make sure the label/);
    expect(writes.some((write) => write.includes("/labels "))).toBe(false);
    expect(writes).toEqual([]);
  });

  it("refuses what GitHub gives in a shape it doesn't expect", () => {
    const { gh } = fakeGh({ open: [{ ...pr(1), headRefOid: "not a sha" }] });
    expect(() => flagAwaitingReview({ dryRun: true, now: NOW }, gh)).toThrow();
  });
});

describe("the workflows that run it (#1931)", () => {
  const read = (name: string) =>
    readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8");
  const nameOf = (workflow: string) => /^name: (.+)$/m.exec(workflow)?.[1]?.trim();

  it("wakes on CI and on a PR's state through workflow_run, never pull_request_target", () => {
    const awaiting = read("awaiting-review.yml");
    // GitHub blocks pull_request_target in public repositories by default since 2 Dec 2026.
    expect(awaiting).not.toMatch(/^\s*pull_request_target:/m);
    const listed = /^\s*workflows: \[(.+)\]$/m.exec(awaiting)?.[1];
    const names = (listed ?? "").split(/",\s*"/).map((each) => each.replaceAll('"', ""));
    // Each by its `name:`: a renamed workflow would wake nothing, with no error anywhere.
    expect(names).toEqual([nameOf(read("ci.yml")), nameOf(read("pull-request-state.yml"))]);
  });

  it("signals from a workflow that has no permissions and runs nothing of the PR's", () => {
    const state = read("pull-request-state.yml");
    expect(state).toContain(
      [
        "on:",
        "  pull_request:",
        "    branches: [main]",
        "    types: [auto_merge_enabled, converted_to_draft, closed]",
      ].join("\n"),
    );
    expect(state).toMatch(/^permissions: \{\}$/m);
    expect(state).not.toMatch(/uses:|checkout|\$\{\{/);
  });
});
