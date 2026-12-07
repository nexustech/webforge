import { readFileSync } from "node:fs";
import type { Gh } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import {
  type CiRun,
  comment,
  flagAwaitingReview,
  isCandidate,
  LABEL,
  marker,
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

  it("labels a green PR and comments once for its head", () => {
    const first = plan({ open: [pr(1)], labelled: [], passed, commented: new Map() });
    expect(first.add).toEqual([1]);
    expect(first.comment.map((p) => p.number)).toEqual([1]);
    expect(first.remove).toEqual([]);

    // The next run finds the label and the comment, and changes nothing.
    const again = plan({
      open: [pr(1, { labels: LABELLED })],
      labelled: [],
      passed,
      commented: new Map([[1, new Set([HEAD])]]),
    });
    expect(again).toMatchObject({ add: [], comment: [], remove: [] });
    expect(again.waiting.map((p) => p.number)).toEqual([1]);
  });

  it("comments again when a new head passes, keeping the label", () => {
    const changes = plan({
      open: [pr(1, { labels: LABELLED, headRefOid: NEW_HEAD })],
      labelled: [1],
      passed,
      commented: new Map([[1, new Set([HEAD])]]),
    });
    expect(changes).toMatchObject({ add: [], remove: [] });
    expect(changes.comment.map((p) => p.head)).toEqual([NEW_HEAD]);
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
      commented: new Map(),
    });
    expect(changes).toMatchObject({ add: [], comment: [], remove: [1, 2, 3], waiting: [] });
  });

  it("takes it off a PR that closed, merged or left main, found by search alone", () => {
    const changes = plan({
      open: [pr(1, { labels: LABELLED })],
      labelled: [7, 1, 5],
      passed,
      commented: new Map(),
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
      commented: new Map(),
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
      commented: new Map(),
    });
    expect(changes.waiting.map((p) => p.number)).toEqual([2, 3, 1]);
  });
});

describe("what it writes", () => {
  it("comments with the short head and a marker found again by the full one", () => {
    const body = comment(HEAD);
    expect(body.startsWith(marker(HEAD))).toBe(true);
    expect(body).toContain("CI passed on `aaaaaaa`, with auto-merge off.");
    expect(body).toContain(LABEL);
  });

  it("says whose move it is now that a PR is sent for review while CI runs (#1921)", () => {
    const body = comment(HEAD);
    // Sent already, as a rule: its stream says it's green, or sends it if it hasn't yet.
    expect(body).toContain(
      "Its stream tells the coordinating session it's green, or sends it for its merge review if it hasn't yet.",
    );
    expect(body).not.toContain("waits for its merge review");
  });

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
          head: HEAD,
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
 * A `gh` that answers the reads from `open`, `labelled`, `runs` (by head) and `comments` (heads
 * already commented, by PR), fails the writes `failing` matches, and records every write.
 */
function fakeGh(state: {
  open: PullRequest[];
  labelled?: number[];
  runs?: Record<string, CiRun[]>;
  comments?: Record<number, string[]>;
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
    const comments = /^api repos\/\{owner\}\/\{repo\}\/issues\/(\d+)\/comments --paginate/.exec(
      line,
    );
    if (comments)
      return (state.comments?.[Number(comments[1])] ?? []).map((h) => `${h}\n`).join("");
    if (state.failing?.test(line)) throw new Error("HTTP 404: Not Found\nmore detail");
    writes.push(line.split("\n")[0] ?? "");
    return "";
  };
  return { gh, writes };
}

describe("flagging the pull requests on GitHub", () => {
  const green = { [HEAD]: [run("2026-11-29T11:00:00Z", "completed", "success")] };

  it("creates the label, labels, comments and takes labels off", () => {
    const { gh, writes } = fakeGh({
      open: [pr(1), pr(2, { isDraft: true, labels: LABELLED }), pr(3, { autoMergeRequest: {} })],
      labelled: [9],
      runs: green,
    });
    const result = flagAwaitingReview({ dryRun: false, now: NOW }, gh);
    expect(writes).toEqual([
      `label create ${LABEL} --color fbca04 --description CI passed, auto-merge off: its merge review, or auto-merge once reviewed --force`,
      `api -X POST repos/{owner}/{repo}/issues/1/labels -f labels[]=${LABEL}`,
      `api -X POST repos/{owner}/{repo}/issues/1/comments -f body=${marker(HEAD)}`,
      "api -X DELETE repos/{owner}/{repo}/issues/2/labels/awaiting%20merge%20review",
      "api -X DELETE repos/{owner}/{repo}/issues/9/labels/awaiting%20merge%20review",
    ]);
    expect(result.lines).toContain(`Done: label #1 "${LABEL}".`);
    expect(result.lines).toContain("#1 is green with auto-merge off: CI passed 30 min ago.");
    expect(result.section).toContain("| [#1](https://github.com/o/r/pull/1) PR 1 | 30 min |");
  });

  it("changes nothing on a dry run, and says what it would do", () => {
    const { gh, writes } = fakeGh({ open: [pr(1)], labelled: [4], runs: green });
    const result = flagAwaitingReview({ dryRun: true, now: NOW }, gh);
    expect(writes).toEqual([]);
    expect(result.lines).toEqual([
      `Would make sure the label "${LABEL}" exists.`,
      `Would label #1 "${LABEL}".`,
      "Would comment on #1: CI passed on aaaaaaa.",
      `Would take "${LABEL}" off #4.`,
      "#1 is green with auto-merge off: CI passed 30 min ago.",
    ]);
  });

  it("doesn't comment twice on a head, and says when nothing waits", () => {
    const labelledGreen = fakeGh({
      open: [pr(1, { labels: LABELLED })],
      runs: green,
      comments: { 1: [HEAD] },
    });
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
    expect(writes.some((write) => write.includes("/comments"))).toBe(true);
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
