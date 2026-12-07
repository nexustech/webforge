import type { GhAsync } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import {
  docsOnly,
  main,
  type Pull,
  QUERY_PAUSE_MS,
  report,
  SLOW_DOWN,
  shownMinutes,
  slowDownFor,
  stagesOf,
} from "./merge-stages.js";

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

  it("counts a PR as merged without auto-merge when it was turned off after its last arming", () => {
    const stages = stagesOf(
      pull(6, {
        created: "2026-12-01T09:00:00Z",
        merged: "2026-12-01T12:00:00Z",
        events: [
          [ARMED, "2026-12-01T10:00:00Z"],
          ["AutoMergeDisabledEvent", "2026-12-01T11:00:00Z"],
        ],
        passed: [["2026-12-01T09:30:00Z"]],
      }),
    );
    expect(stages).toMatchObject({ armed: false, armedToMerged: undefined });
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
  /** A PR's query, not the check of GraphQL's points. */
  const isQuery = (call: readonly string[]) => call.some((arg) => arg.startsWith("number="));

  /** A `gh` answering for PRs 7, 8 and 9 (docs only), with `points` of GraphQL's hour left. */
  function fakeGh(points = 5000, refusals: string[] = [], listRefusals: string[] = []) {
    const calls: string[][] = [];
    const gh: GhAsync = async (args) => {
      calls.push([...args]);
      // GraphQL's own quota, as GraphQL gives it; there's no REST call.
      if (args.at(-1)?.includes("rateLimit")) {
        return JSON.stringify({
          data: { rateLimit: { remaining: points, resetAt: "2026-12-07T17:40:15Z" } },
        });
      }
      if (args[0] === "pr") {
        const refused = listRefusals.shift();
        if (refused !== undefined) throw new Error(refused);
        return JSON.stringify([{ number: 7 }, { number: 8 }, { number: 9 }]);
      }
      const refusal = refusals.shift();
      if (refusal !== undefined) throw new Error(refusal);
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
    const pauses: number[] = [];
    await main(["--since", "2026-11-30", "--until", "2026-12-06"], {
      gh,
      print: (text) => printed.push(text),
      pause: async (ms) => pauses.push(ms),
    });
    expect(calls[1]).toContain("merged:2026-11-30..2026-12-06");
    expect(calls.filter(isQuery)).toHaveLength(3);
    // One at a time, a second apart.
    expect(pauses).toEqual([QUERY_PAUSE_MS, QUERY_PAUSE_MS]);
    expect(printed[0]).toContain("1 docs-only ones left out");
    expect(printed[0]).toContain("| Ready → merged | 2 | 1 h 00 min | 1 h 00 min |");
    expect(printed[1]).toBe("Read in 5 GitHub API calls.");
  });

  it("waits as GitHub asks when a secondary limit refuses a query, then tries it again", async () => {
    const { gh, calls } = fakeGh(5000, [
      "Command failed: gh api graphql\nGraphQL: API rate limit already exceeded for user ID 1.",
      "Command failed: gh api graphql\ngh: You have exceeded a secondary rate limit (HTTP 403)\nretry-after: 30",
    ]);
    const printed: string[] = [];
    const pauses: number[] = [];
    await main(["--since", "2026-11-30"], {
      gh,
      print: (text) => printed.push(text),
      pause: async (ms) => pauses.push(ms),
    });
    expect(pauses.slice(0, 2)).toEqual([SLOW_DOWN.waitMs, 30_000]);
    expect(printed[0]).toBe("GitHub asked to slow down: waiting 60 s.");
    expect(calls.filter(isQuery)).toHaveLength(5);
  });

  it("gives up after its tries, and never waits on another failure", async () => {
    const limited = "gh: You have exceeded a secondary rate limit (HTTP 403)";
    const tooMany = fakeGh(5000, [limited, limited, limited]);
    await expect(
      main(["--since", "2026-11-30"], {
        gh: tooMany.gh,
        print: () => undefined,
        pause: async () => undefined,
      }),
    ).rejects.toThrow("secondary rate limit");
    const other = fakeGh(5000, ["gh: Not Found (HTTP 404)"]);
    const pauses: number[] = [];
    await expect(
      main(["--since", "2026-11-30"], {
        gh: other.gh,
        print: () => undefined,
        pause: async (ms) => pauses.push(ms),
      }),
    ).rejects.toThrow("404");
    expect(pauses).toEqual([]);
  });

  it("reads how long GitHub asks it to wait", () => {
    expect(slowDownFor(new Error("secondary rate limit\nRetry-After: 45"))).toBe(45_000);
    expect(slowDownFor(new Error("API rate limit already exceeded"))).toBe(SLOW_DOWN.waitMs);
    expect(slowDownFor(new Error("Forbidden (HTTP 403)"))).toBe(SLOW_DOWN.waitMs);
    expect(slowDownFor(new Error("Server Error (HTTP 502)"))).toBeUndefined();
  });

  it("stops before its first query when the window would leave too few GraphQL points", async () => {
    // The list's 10 and three PRs at 4 points each, and 1,000 left for everyone else: 1,021 isn't enough.
    const { gh, calls } = fakeGh(1021);
    await expect(main(["--since", "2026-11-30"], { gh, print: () => undefined })).rejects.toThrow(
      "1021 of the hour's GraphQL points are left, shared by every session here: listing and reading 3 pull requests takes about 22",
    );
    expect(calls.some(isQuery)).toBe(false);
  });

  it("reads GraphQL's points before anything else, and doesn't list at none", async () => {
    const { gh, calls } = fakeGh(0);
    await expect(main(["--since", "2026-11-30"], { gh, print: () => undefined })).rejects.toThrow(
      "0 of the hour's GraphQL points are left, shared by every session here: listing the pull requests takes about 10",
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.at(-1)).toContain("rateLimit");
  });

  it("waits as GitHub asks when it refuses the list too", async () => {
    const { gh } = fakeGh(5000, [], ["gh: You have exceeded a secondary rate limit (HTTP 403)"]);
    const pauses: number[] = [];
    await main(["--since", "2026-11-30"], {
      gh,
      print: () => undefined,
      pause: async (ms) => pauses.push(ms),
    });
    expect(pauses[0]).toBe(SLOW_DOWN.waitMs);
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
