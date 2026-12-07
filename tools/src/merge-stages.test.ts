import type { GhAsync } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import { docsOnly, main, type Pull, report, shownMinutes, stagesOf } from "./merge-stages.js";

/** A PR's records as the query gives them: its events, and each head's "CI passed" runs. */
function pull(
  number: number,
  times: {
    created: string;
    merged: string;
    events?: [string, string][];
    passed?: (string | [string, string])[][];
    files?: string[];
  },
): Pull {
  const files = times.files ?? ["packages/model/src/site.ts"];
  return {
    number,
    createdAt: times.created,
    mergedAt: times.merged,
    files: { totalCount: files.length, nodes: files.map((path) => ({ path })) },
    timelineItems: {
      nodes: (times.events ?? []).map(([__typename, createdAt]) => ({ __typename, createdAt })),
    },
    commits: {
      nodes: (times.passed ?? []).map((runs) => ({
        commit: {
          checkSuites: {
            nodes: [
              {
                checkRuns: {
                  nodes: runs.map((run) =>
                    typeof run === "string"
                      ? { conclusion: "SUCCESS", completedAt: run }
                      : { conclusion: run[0], completedAt: run[1] },
                  ),
                },
              },
            ],
          },
        },
      })),
    },
  };
}

const READY = "ReadyForReviewEvent";
const DRAFT = "ConvertToDraftEvent";
const ARMED = "AutoMergeEnabledEvent";
const SQUASH = "AutoSquashEnabledEvent";

describe("stagesOf", () => {
  it("times a PR from ready to green to armed to merged", () => {
    // PR 2128's day, 7 Dec: opened as a draft, ready at 10:00, green at 10:40, armed at 11:00.
    const stages = stagesOf(
      pull(2128, {
        created: "2026-12-07T09:00:00Z",
        merged: "2026-12-07T12:00:00Z",
        events: [
          [READY, "2026-12-07T10:00:00Z"],
          [SQUASH, "2026-12-07T11:00:00Z"],
        ],
        // A green run before it was ready doesn't count; a later head's green does.
        passed: [
          ["2026-12-07T09:30:00Z"],
          [["FAILURE", "2026-12-07T10:20:00Z"]],
          ["2026-12-07T10:40:00Z"],
        ],
      }),
    );
    expect(stages).toEqual({
      number: 2128,
      readyToGreen: 40,
      greenToArmed: 20,
      armedToMerged: 60,
      readyToMerged: 120,
      armed: true,
      armedBeforeGreen: false,
    });
  });

  it("counts from the last time it was made ready, after going back to draft", () => {
    const stages = stagesOf(
      pull(1, {
        created: "2026-12-01T09:00:00Z",
        merged: "2026-12-01T13:00:00Z",
        events: [
          [READY, "2026-12-01T09:10:00Z"],
          [DRAFT, "2026-12-01T09:30:00Z"],
          [READY, "2026-12-01T11:00:00Z"],
          [ARMED, "2026-12-01T12:00:00Z"],
        ],
        passed: [["2026-12-01T09:40:00Z"], ["2026-12-01T11:30:00Z"]],
      }),
    );
    expect(stages.readyToGreen).toBe(30);
    expect(stages.readyToMerged).toBe(120);
  });

  it("takes the first green after ready, on any head, though a later push went green again", () => {
    const stages = stagesOf(
      pull(2, {
        created: "2026-12-01T09:00:00Z",
        merged: "2026-12-01T11:00:00Z",
        events: [[ARMED, "2026-12-01T10:30:00Z"]],
        passed: [["2026-12-01T09:20:00Z"], ["2026-12-01T10:20:00Z"]],
      }),
    );
    // Opened ready: it counts from its opening.
    expect(stages.readyToGreen).toBe(20);
    expect(stages.greenToArmed).toBe(70);
  });

  it("counts 0 for the review's wait when auto-merge went on before CI was green", () => {
    const stages = stagesOf(
      pull(3, {
        created: "2026-12-01T09:00:00Z",
        merged: "2026-12-01T10:00:00Z",
        events: [[ARMED, "2026-12-01T09:05:00Z"]],
        passed: [["2026-12-01T09:30:00Z"]],
      }),
    );
    expect(stages).toMatchObject({ greenToArmed: 0, armedToMerged: 55, armedBeforeGreen: true });
  });

  it("leaves out the armed stages of a PR merged without auto-merge", () => {
    const stages = stagesOf(
      pull(4, {
        created: "2026-12-01T09:00:00Z",
        merged: "2026-12-01T09:50:00Z",
        passed: [["2026-12-01T09:30:00Z"]],
      }),
    );
    expect(stages).toMatchObject({
      readyToGreen: 30,
      greenToArmed: undefined,
      armedToMerged: undefined,
      readyToMerged: 50,
      armed: false,
    });
  });

  it("takes the last arming before the merge, once auto-merge was turned off and on", () => {
    const stages = stagesOf(
      pull(5, {
        created: "2026-12-01T09:00:00Z",
        merged: "2026-12-01T12:00:00Z",
        events: [
          [ARMED, "2026-12-01T10:00:00Z"],
          [SQUASH, "2026-12-01T11:30:00Z"],
        ],
        passed: [["2026-12-01T09:30:00Z"]],
      }),
    );
    expect(stages.armedToMerged).toBe(30);
  });
});

describe("docsOnly", () => {
  const times = { created: "2026-12-01T09:00:00Z", merged: "2026-12-01T10:00:00Z" };

  it("takes docs, the spec, research and Markdown anywhere as docs, by ci.yml's rule", () => {
    expect(
      docsOnly(pull(1, { ...times, files: ["docs/help/a.md", "spec/04.md", "README.md"] })),
    ).toBe(true);
    expect(docsOnly(pull(2, { ...times, files: ["docs/a.md", "tools/src/x.ts"] }))).toBe(false);
  });

  it("never takes a PR whose files GitHub cut at 100 as docs-only", () => {
    const many = pull(3, { ...times, files: ["docs/a.md"] });
    expect(docsOnly({ ...many, files: { ...many.files, totalCount: 140 } })).toBe(false);
  });
});

describe("report", () => {
  it("gives each stage's count, median and p75, and says what's counted apart", () => {
    const stages = [10, 20, 30, 40].map((minutes, at) =>
      stagesOf(
        pull(at + 1, {
          created: "2026-12-01T09:00:00Z",
          merged: "2026-12-01T13:00:00Z",
          events: at === 3 ? [] : [[ARMED, "2026-12-01T12:00:00Z"]],
          passed: [[`2026-12-01T09:${String(minutes).padStart(2, "0")}:00Z`]],
        }),
      ),
    );
    const text = report(stages, { since: "2026-11-30", until: "2026-12-06", docsOnly: 2 });
    expect(text).toContain(
      "the 4 code pull requests merged into main from 2026-11-30 to 2026-12-06 (UTC), from `pnpm merge-stages`; 2 docs-only ones left out:",
    );
    expect(text).toContain('| Ready → first green "CI passed" | 4 | 25 min | 40 min |');
    expect(text).toContain("| Auto-merge on → merged | 3 | 1 h 00 min | 1 h 00 min |");
    expect(text).toContain("| Ready → merged | 4 | 4 h 00 min | 4 h 00 min |");
    expect(text).toContain("1 merged without auto-merge");
  });

  it("shows minutes, and hours past an hour", () => {
    expect(shownMinutes(42.4)).toBe("42 min");
    expect(shownMinutes(185)).toBe("3 h 05 min");
  });
});

describe("main", () => {
  /** A `gh` answering for PRs 7, 8 and 9 (docs only), with `points` of GraphQL's hour left. */
  function fakeGh(points = 5000) {
    const calls: string[][] = [];
    const gh: GhAsync = async (args) => {
      calls.push([...args]);
      if (args[1] === "rate_limit") {
        return `${args.at(-1)?.includes("graphql") ? points : 5000}\n1796261837\n`;
      }
      if (args[0] === "pr") return JSON.stringify([{ number: 7 }, { number: 8 }, { number: 9 }]);
      const number = Number(args.find((arg) => arg.startsWith("number="))?.slice(7));
      return JSON.stringify({
        data: {
          repository: {
            pullRequest: pull(number, {
              created: "2026-12-01T09:00:00Z",
              merged: "2026-12-01T10:00:00Z",
              passed: [["2026-12-01T09:30:00Z"]],
              ...(number === 9
                ? { files: ["docs/help/editor.md", "spec/04-implementation-plan.md"] }
                : {}),
            }),
          },
        },
      });
    };
    return { gh, calls };
  }

  it("reads each PR merged in the window in one query, and prints the code PRs' report", async () => {
    const { gh, calls } = fakeGh();
    const printed: string[] = [];
    await main(["--since", "2026-11-30", "--until", "2026-12-06"], {
      gh,
      print: (text) => printed.push(text),
    });
    expect(calls[1]).toContain("merged:2026-11-30..2026-12-06");
    expect(calls.filter((call) => call[1] === "graphql")).toHaveLength(3);
    expect(printed[0]).toContain("1 docs-only ones left out");
    expect(printed[0]).toContain("| Ready → merged | 2 | 1 h 00 min | 1 h 00 min |");
    expect(printed[1]).toBe("Read in 5 GitHub API calls.");
  });

  it("stops before its first query when the window would leave too few GraphQL points", async () => {
    // Three PRs at 4 points each, and 1,000 left for everyone else: 1,011 isn't enough.
    const { gh, calls } = fakeGh(1011);
    await expect(main(["--since", "2026-11-30"], { gh, print: () => undefined })).rejects.toThrow(
      "1011 of the hour's GraphQL points are left, shared by every session here: 3 pull requests take about 12",
    );
    expect(calls.some((call) => call[1] === "graphql")).toBe(false);
  });

  it("asks for --since as a date", async () => {
    const gh: GhAsync = async () => "5000\n0\n";
    await expect(main([], { gh, print: () => undefined })).rejects.toThrow(
      "--since <date> is needed",
    );
    await expect(main(["--since", "monday"], { gh, print: () => undefined })).rejects.toThrow(
      "--since is a date",
    );
  });
});
