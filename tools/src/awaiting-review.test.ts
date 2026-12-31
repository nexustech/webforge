import { readFileSync } from "node:fs";
import type { Gh } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import {
  type CiRun,
  isCandidate,
  listAwaitingReview,
  type PullRequest,
  parseArgs,
  passedAt,
  section,
  waited,
} from "./awaiting-review.js";
import { ciJobs, stepOf } from "./lib/ci-jobs.test-helper.js";

const HEAD = "a".repeat(40);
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
    ...changes,
  };
}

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
          head: HEAD,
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
  it("takes --section or --json", () => {
    expect(parseArgs([])).toEqual({});
    expect(parseArgs(["--section", "s.md"])).toEqual({ section: "s.md" });
    expect(parseArgs(["--json"])).toEqual({ json: true });
    expect(parseArgs(["--json", "--section", "s.md"])).toHaveProperty("error");
    expect(parseArgs(["--dry-run"])).toHaveProperty("error", expect.stringContaining("Usage"));
    expect(parseArgs(["--other"])).toHaveProperty("error", expect.stringContaining("Usage"));
    expect(parseArgs(["--section"])).toHaveProperty("error", expect.stringContaining("Usage"));
  });
});

/** A `gh` that answers the reads from `open` and `runs` (by head), and refuses any other call. */
function fakeGh(open: PullRequest[], runs: Record<string, CiRun[]> = {}): Gh {
  return (args) => {
    const line = args.join(" ");
    if (line.startsWith("pr list --base main")) return JSON.stringify(open);
    if (line.startsWith("run list")) {
      return JSON.stringify(runs[args[args.indexOf("--commit") + 1] ?? ""] ?? []);
    }
    throw new Error(`Command failed: gh ${line}\nHTTP 403: Resource not accessible`);
  };
}

describe("reading the pull requests on GitHub", () => {
  const green = { [HEAD]: [run("2026-11-29T11:00:00Z", "completed", "success")] };

  it("lists each green one with auto-merge off, and asks GitHub for no change (#3036)", () => {
    const open = [pr(1), pr(2, { isDraft: true }), pr(3, { autoMergeRequest: {} })];
    const result = listAwaitingReview(NOW, fakeGh(open, green));
    expect(result.lines).toEqual(["#1 is green with auto-merge off: CI passed 30 min ago."]);
    expect(result.section).toContain("| [#1](https://github.com/o/r/pull/1) PR 1 | 30 min |");
    expect(result.section).not.toContain("label");
    // What the coordinating session's watcher reads.
    expect(result.waiting).toEqual([expect.objectContaining({ number: 1, head: HEAD })]);
  });

  it("lists the longest wait first", () => {
    const later = "c".repeat(40);
    const runs = { ...green, [later]: [run("2026-11-29T09:00:00Z", "completed", "success")] };
    const open = [pr(1), pr(2), pr(3, { headRefOid: later })];
    const { lines } = listAwaitingReview(NOW, fakeGh(open, runs));
    expect(lines.map((line) => line.split(" ")[0])).toEqual(["#3", "#1", "#2"]);
  });

  it("says when nothing waits", () => {
    expect(listAwaitingReview(NOW, fakeGh([pr(1)])).lines).toEqual([
      "No pull request is green with auto-merge off.",
    ]);
  });

  it("fails, with GitHub's own reason, when a pull request's CI can't be read", () => {
    const refused: Gh = (args) => {
      if (args[0] === "pr") return JSON.stringify([pr(1)]);
      throw new Error("Command failed: gh run list\nHTTP 403: Resource not accessible");
    };
    expect(() => listAwaitingReview(NOW, refused)).toThrow("HTTP 403: Resource not accessible");
  });

  it("refuses what GitHub gives in a shape it doesn't expect", () => {
    const odd = fakeGh([{ ...pr(1), headRefOid: "not a sha" }]);
    expect(() => listAwaitingReview(NOW, odd)).toThrow();
  });
});

describe("the hourly report that runs it (#3036)", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/merge-queue.yml", import.meta.url),
    "utf8",
  );
  const report = ciJobs(workflow).get("report") ?? "";
  const steps = report.split("\n      - name: ").slice(1);

  it("goes out whatever couldn't be read, and still fails", () => {
    // Each step's own failure fails the job: none is let off.
    expect(report).not.toContain("continue-on-error");
    const always = steps.filter((step) => step.includes(`\n        if: \${{ !cancelled() }}\n`));
    expect(always.map((step) => step.split("\n")[0])).toEqual([
      "List the pull requests the queue re-armed",
      "Write the report",
    ]);
    expect(steps.at(-1)).toMatch(/^Write the report\n/);
  });

  it("fails for a pull request it couldn't read, once the report is out", () => {
    const write = stepOf(report, "Write the report") ?? "";
    // Its CI, how far behind it is, its files, and the row for it.
    expect(write.match(/^ +gap=true$/gm)).toHaveLength(4);
    expect(write).toContain("--jq '.[].filename') || return 2\n");
    expect(write.trimEnd()).toMatch(/\n {10}finish$/);
    expect(write).toContain('if [ "$DRY_RUN" = true ]; then finish; fi');
  });

  it("can't change a pull request", () => {
    expect(report).toContain("\n      pull-requests: read\n");
  });
});
