import { readFileSync } from "node:fs";
import type { CiState } from "@webforge/tools/ci-of";
import type { Gh } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import { ciJobs, needsOf } from "./lib/ci-jobs.test-helper.js";
import {
  FAILED_CI_HOLD_MINUTES,
  type Io,
  nextMove,
  parseArgs,
  parseRearms,
  type QueuedPr,
  REARM_AFTER_MINUTES,
  type Rearm,
  rearmBlock,
  rearmSection,
  recentRearms,
  runQueue,
  summary,
  withoutRearm,
  withRearm,
} from "./merge-queue.js";

// The merge queue's decisions (#2132), on the states GitHub recorded: PRs 2106 and 2107 on 7 Dec
// 2026 (CI run 47793700660 was 2107's: attempt 2 failed at 10:35:06, attempt 3, re-run at 10:44,
// passed at 11:01), PR 2128 on 7 Dec ("CI passed" at 11:53:42 on 4247680, merged at 12:00 once the
// coordinator re-armed it), and PRs 1962 and 2021 on 5 Dec, CLEAN and green, which never merged by
// themselves.

const HEAD_2107 = "079fa45ee5d18aac25bf33e8536d395b1ef61d01";
const HEAD_2106 = "87e5c5624b42c7692e7c40073ca004e62228818d";
const HEAD_2128 = "42476803c93776b840dd1a1229a243dc1b7ea29a";
const HEAD_1962 = "862c1fa07a41c5d000847e3df1fc47cbd13b30fc";
const HEAD_2021 = "2cceedd0832e0fbc8776de3588cb1a0ec178265d";
const NEW_HEAD = "b".repeat(40);

const at = (time: string) => new Date(time);

function queued(number: number, changes: Partial<QueuedPr> = {}): QueuedPr {
  return {
    number,
    branch: `chore/branch-${number}`,
    head: String(number % 10).repeat(40),
    mergeState: "BLOCKED",
    behindBy: 0,
    ci: "RUNNING",
    ciRunId: number * 100,
    isReleasePr: false,
    autoMergeEnabledAt: "2026-12-07T08:00:00Z",
    ...changes,
  };
}

/** 7 Dec, 10:35: 2107 up to date, its CI's second attempt just failed; 2106 behind main. */
const pr2107 = queued(2107, {
  branch: "fix/2105-main-frame-navigation",
  head: HEAD_2107,
  ci: "FAILURE",
  ciRunId: 47793700660,
  ciEndedAt: "2026-12-07T10:35:06Z",
  autoMergeEnabledAt: "2026-12-07T09:40:00Z",
});
const pr2106 = queued(2106, {
  branch: "refactor/1972-switches",
  head: HEAD_2106,
  behindBy: 1,
  ci: "SUCCESS",
  docsOnly: false,
  autoMergeEnabledAt: "2026-12-07T08:40:00Z",
});

/** 7 Dec: 2128 armed, up to date, CLEAN, "CI passed" green on its head at 11:53:42. */
const pr2128 = queued(2128, {
  branch: "refactor/1989-worker-jobs",
  head: HEAD_2128,
  mergeState: "CLEAN",
  ci: "SUCCESS",
  ciPassedAt: "2026-12-07T11:53:42Z",
  autoMergeEnabledAt: "2026-12-07T11:35:00Z",
});

const none: readonly Rearm[] = [];

describe("the failed-CI hold (7 Dec, 2106 and 2107)", () => {
  it("holds for an up-to-date PR whose CI failed a minute ago, and doesn't update another", () => {
    const move = nextMove([pr2107, pr2106], { now: at("2026-12-07T10:36:00Z"), rearmed: none });
    expect(move).toMatchObject({
      kind: "hold",
      number: 2107,
      ci: "FAILURE",
      failedAt: "2026-12-07T10:35:06Z",
      until: "2026-12-07T10:50:06.000Z",
    });
  });

  it(`moves on ${FAILED_CI_HOLD_MINUTES} minutes after the failure: 2106 is updated`, () => {
    const move = nextMove([pr2107, pr2106], { now: at("2026-12-07T10:51:06Z"), rearmed: none });
    expect(move).toMatchObject({
      kind: "update",
      candidates: [{ number: 2106, branch: "refactor/1972-switches", head: HEAD_2106 }],
      notes: ["#2107 failed CI (FAILURE): its stream fixes it."],
    });
  });

  it("waits for 2107 once its stream re-runs it (10:44), with both armed", () => {
    const rerun = { ...pr2107, ci: "RUNNING", ciEndedAt: undefined };
    const move = nextMove([pr2106, rerun], { now: at("2026-12-07T10:45:00Z"), rearmed: none });
    expect(move).toMatchObject({ kind: "wait", number: 2107 });
  });

  it("holds for TIMED_OUT and STARTUP_FAILURE as for FAILURE", () => {
    for (const ci of ["TIMED_OUT", "STARTUP_FAILURE"]) {
      const move = nextMove([{ ...pr2107, ci }, pr2106], {
        now: at("2026-12-07T10:40:00Z"),
        rearmed: none,
      });
      expect(move.kind).toBe("hold");
    }
  });

  it("never holds for a failed PR behind main, or one whose failure time isn't known", () => {
    const behind = { ...pr2107, behindBy: 2 };
    const unknown = { ...pr2107, ciEndedAt: undefined };
    for (const failed of [behind, unknown]) {
      const move = nextMove([failed, pr2106], { now: at("2026-12-07T10:36:00Z"), rearmed: none });
      expect(move).toMatchObject({ kind: "update", candidates: [{ number: 2106 }] });
      expect(move.notes).toEqual(["#2107 failed CI (FAILURE): its stream fixes it."]);
    }
  });
});

describe(`the re-arm, after ${REARM_AFTER_MINUTES} minutes CLEAN and green`, () => {
  it("re-arms 2128, green 12 minutes", () => {
    const move = nextMove([pr2128], { now: at("2026-12-07T12:05:42Z"), rearmed: none });
    expect(move).toMatchObject({
      kind: "rearm",
      number: 2128,
      head: HEAD_2128,
      greenSince: "2026-12-07T11:53:42Z",
    });
  });

  it("waits at 9 minutes", () => {
    const move = nextMove([pr2128], { now: at("2026-12-07T12:02:42Z"), rearmed: none });
    expect(move).toMatchObject({ kind: "wait", number: 2128 });
    expect(move.kind === "wait" && move.why).toContain("for 9 min: re-armed at 10");
  });

  it("doesn't re-arm a head twice", () => {
    const rearmed = [{ pr: 2128, head: HEAD_2128, at: "2026-12-07T12:05:43Z" }];
    const move = nextMove([pr2128], { now: at("2026-12-07T13:07:00Z"), rearmed });
    expect(move).toMatchObject({ kind: "wait", number: 2128 });
    expect(move.kind === "wait" && move.why).toContain(
      "re-armed it on this head at 2026-12-07T12:05:43Z",
    );
  });

  it("re-arms a new head of a PR re-armed before", () => {
    const rearmed = [{ pr: 2128, head: NEW_HEAD, at: "2026-12-07T11:00:00Z" }];
    const move = nextMove([pr2128], { now: at("2026-12-07T12:05:42Z"), rearmed });
    expect(move.kind).toBe("rearm");
  });

  it("re-arms 1962 and 2021 (5 Dec), CLEAN and green, unmerged", () => {
    const pr1962 = queued(1962, {
      branch: "fix/1794-secret-fields",
      head: HEAD_1962,
      mergeState: "CLEAN",
      ci: "SUCCESS",
      ciPassedAt: "2026-12-05T01:02:31Z",
      autoMergeEnabledAt: "2026-12-05T00:20:00Z",
    });
    const pr2021 = queued(2021, {
      branch: "feat/1796-typed-reason",
      head: HEAD_2021,
      mergeState: "CLEAN",
      ci: "SUCCESS",
      ciPassedAt: "2026-12-05T08:10:58Z",
      autoMergeEnabledAt: "2026-12-05T07:50:00Z",
    });
    expect(nextMove([pr1962], { now: at("2026-12-05T01:15:00Z"), rearmed: none })).toMatchObject({
      kind: "rearm",
      number: 1962,
      head: HEAD_1962,
    });
    expect(nextMove([pr2021], { now: at("2026-12-05T08:21:00Z"), rearmed: none })).toMatchObject({
      kind: "rearm",
      number: 2021,
      head: HEAD_2021,
    });
  });

  it("counts from its arming when that came after CI passed", () => {
    const armedLate = { ...pr2128, autoMergeEnabledAt: "2026-12-07T12:03:00Z" };
    const move = nextMove([armedLate], { now: at("2026-12-07T12:05:42Z"), rearmed: none });
    expect(move).toMatchObject({ kind: "wait", number: 2128 });
  });

  it("only waits for a green PR that isn't CLEAN, or whose CI passed time isn't known", () => {
    for (const pr of [
      { ...pr2128, mergeState: "BLOCKED" },
      { ...pr2128, mergeState: "UNKNOWN" },
      { ...pr2128, ciPassedAt: undefined },
    ]) {
      const move = nextMove([pr], { now: at("2026-12-07T14:00:00Z"), rearmed: none });
      expect(move).toMatchObject({ kind: "wait", number: 2128 });
    }
  });

  it("never re-arms the release pull request", () => {
    const release = {
      ...pr2128,
      number: 1914,
      branch: "release-please--branches--main--components--webforge",
      isReleasePr: true,
    };
    const move = nextMove([release], { now: at("2026-12-07T14:00:00Z"), rearmed: none });
    expect(move).toMatchObject({ kind: "wait", number: 1914 });
    expect(move.kind === "wait" && move.why).toContain("release pull request");
  });
});

describe("the rest of the queue, as before", () => {
  const now = at("2026-12-07T12:00:00Z");

  it("says so when nothing is armed", () => {
    expect(nextMove([], { now, rearmed: none })).toMatchObject({
      kind: "nothing",
      why: "No pull requests are waiting to auto-merge.",
    });
  });

  it("keeps one in flight: a PR behind main is never updated while one up to date runs", () => {
    for (const ci of ["RUNNING", "NONE"]) {
      const inFlight = queued(1, { ci, autoMergeEnabledAt: "2026-12-07T10:00:00Z" });
      const behind = queued(2, {
        behindBy: 3,
        docsOnly: true,
        autoMergeEnabledAt: "2026-12-07T09:00:00Z",
      });
      const move = nextMove([inFlight, behind], { now, rearmed: none });
      expect(move).toMatchObject({
        kind: "wait",
        number: 1,
        why: `#1 is in flight (${ci}): waiting for its CI.`,
      });
    }
  });

  it("updates docs-only PRs first, then the oldest arming", () => {
    const older = queued(1, {
      behindBy: 2,
      docsOnly: false,
      autoMergeEnabledAt: "2026-12-07T09:00:00Z",
    });
    const docs = queued(2, {
      behindBy: 2,
      docsOnly: true,
      autoMergeEnabledAt: "2026-12-07T11:00:00Z",
    });
    const newer = queued(3, {
      behindBy: 1,
      docsOnly: false,
      autoMergeEnabledAt: "2026-12-07T10:00:00Z",
    });
    const move = nextMove([newer, docs, older], { now, rearmed: none });
    expect(move.kind === "update" && move.candidates.map((c) => c.number)).toEqual([2, 1, 3]);
  });

  it("skips conflicts and failed CI on a PR behind main", () => {
    const dirty = queued(1, { mergeState: "DIRTY", behindBy: 4, ci: "SUCCESS" });
    const failedBehind = queued(2, {
      behindBy: 1,
      ci: "FAILURE",
      ciEndedAt: "2026-12-07T11:59:00Z",
      autoMergeEnabledAt: "2026-12-07T08:30:00Z",
    });
    const next = queued(3, {
      behindBy: 1,
      ci: "SUCCESS",
      docsOnly: false,
      autoMergeEnabledAt: "2026-12-07T09:00:00Z",
    });
    const move = nextMove([dirty, failedBehind, next], { now, rearmed: none });
    expect(move).toMatchObject({
      kind: "update",
      candidates: [{ number: 3 }],
      notes: [
        "#1 has conflicts with main: its stream resolves them.",
        "#2 failed CI (FAILURE): its stream fixes it.",
      ],
    });
  });

  it("approves a held CI run on an up-to-date head, and warns of one it can't see", () => {
    const waiting = queued(1, { ci: "WAITING", ciRunId: 47_000_000_001 });
    expect(nextMove([waiting, queued(2, { behindBy: 1 })], { now, rearmed: none })).toMatchObject({
      kind: "approve",
      number: 1,
      head: waiting.head,
      runId: 47_000_000_001,
    });
    expect(nextMove([queued(1, { ci: "HELD" })], { now, rearmed: none })).toMatchObject({
      kind: "warn-held",
      number: 1,
    });
  });

  it("notes a cancelled run on an up-to-date head and goes on", () => {
    const cancelled = queued(1, { ci: "CANCELLED" });
    const behind = queued(2, { behindBy: 1, autoMergeEnabledAt: "2026-12-07T09:00:00Z" });
    const move = nextMove([cancelled, behind], { now, rearmed: none });
    expect(move).toMatchObject({
      kind: "update",
      candidates: [{ number: 2 }],
      notes: ["#1's CI ended CANCELLED on an up-to-date head: push or re-run to try again."],
    });
  });

  it("says so when every PR waits on its stream", () => {
    const move = nextMove([queued(1, { mergeState: "DIRTY" })], { now, rearmed: none });
    expect(move).toMatchObject({
      kind: "nothing",
      why: "Nothing to update: every queued pull request is waiting on its stream.",
    });
  });
});

describe("the re-arms' block in the Stuck pull requests issue", () => {
  const now = at("2026-12-07T13:00:00Z");
  const recent: Rearm = { pr: 2128, head: HEAD_2128, at: "2026-12-07T12:05:43Z" };
  const old: Rearm = { pr: 1962, head: HEAD_1962, at: "2026-12-05T01:15:00Z" };

  it("parses the block, and nothing from a body without one or with a broken one", () => {
    expect(parseRearms(`text\n\n${rearmBlock([recent, old])}\n`)).toEqual([recent, old]);
    expect(parseRearms("no block here")).toEqual([]);
    expect(parseRearms("<!-- merge-queue:re-armed [{not json -->")).toEqual([]);
    expect(parseRearms('<!-- merge-queue:re-armed [{"pr":1}] -->')).toEqual([]);
  });

  it("adds a re-arm to a body without a block, and to one with a block, dropping old ones", () => {
    const added = withRearm("Report.", recent, now);
    expect(added).toBe(`Report.\n\n${rearmBlock([recent])}\n`);
    const second: Rearm = { pr: 2130, head: NEW_HEAD, at: "2026-12-07T12:59:00Z" };
    const body = `Report.\n\n${rearmBlock([recent, old])}\n\nMore.`;
    expect(withRearm(body, second, now)).toBe(
      `Report.\n\n${rearmBlock([second, recent])}\n\nMore.`,
    );
  });

  it("keeps the last 24 hours, newest first", () => {
    const edge: Rearm = { pr: 5, head: NEW_HEAD, at: "2026-12-06T13:00:00Z" };
    const inside: Rearm = { pr: 6, head: NEW_HEAD, at: "2026-12-06T13:01:00Z" };
    expect(recentRearms([old, inside, edge, recent], now)).toEqual([recent, inside]);
  });

  it("lists the re-arms of the last 24 hours, open and merged alike, and carries them on", () => {
    const text = rearmSection([old, recent], now);
    expect(text).toContain("### Re-armed by the queue in the last 24 hours");
    expect(text).toContain("| #2128 | `4247680` | 2026-12-07 12:05 UTC |");
    expect(text).not.toContain("#1962");
    expect(parseRearms(text)).toEqual([recent]);
    const empty = rearmSection([old], now);
    expect(empty).toContain("\nNone.\n");
    expect(parseRearms(empty)).toEqual([]);
  });
});

describe("the command line and the summary", () => {
  it("takes --dry-run and --report-section", () => {
    expect(parseArgs([])).toEqual({ dryRun: false });
    expect(parseArgs(["--dry-run"])).toEqual({ dryRun: true });
    expect(parseArgs(["--report-section", "r.md"])).toEqual({
      dryRun: false,
      reportSection: "r.md",
    });
    expect(parseArgs(["--other"])).toHaveProperty("error", expect.stringContaining("Usage"));
  });

  it("names both waits and lists what it said, without the annotations", () => {
    const text = summary(["#1 is in flight (RUNNING): waiting for its CI.", "::warning::Held."]);
    expect(text).toContain(`${FAILED_CI_HOLD_MINUTES} min`);
    expect(text).toContain(`${REARM_AFTER_MINUTES} min`);
    expect(text).toContain("\n- Held.\n");
  });
});

/** A PR as `gh pr list --json` lists it. */
function listed(pr: QueuedPr, labels: string[] = []) {
  return {
    number: pr.number,
    isDraft: false,
    isCrossRepository: false,
    headRefName: pr.branch,
    headRefOid: pr.head,
    mergeStateStatus: pr.mergeState,
    autoMergeRequest: { enabledAt: pr.autoMergeEnabledAt, mergeMethod: "SQUASH" },
    labels: labels.map((name) => ({ name })),
  };
}

interface FakeState {
  /** What each `pr list` gives, in turn: the last one again once they run out. */
  lists: unknown[][];
  behind: Record<string, number>;
  ci: Record<string, CiState>;
  passed?: Record<string, string>;
  files?: Record<number, string[]>;
  issueBody?: string | undefined;
  states?: string[];
  newHead?: string;
  failing?: RegExp;
  /** A call that fails the first time only. */
  failingOnce?: RegExp | undefined;
  env?: Record<string, string>;
  /** PRs whose auto-merge is off when the queue looks again just before a re-arm. */
  disarmed?: number[];
  /** Each PR's head, as the queue's watch reads it. */
  heads?: Record<number, string>;
  /** CI states that replace `ci`'s from a time on: a re-run, say. */
  ciFrom?: { at: string; ci: Record<string, CiState> };
  now: string;
}

/**
 * An {@link Io} answering from `state`, recording every call that changes GitHub, with its env.
 * Its clock moves on only as it pauses.
 */
function fakeIo(state: FakeState): {
  io: Io;
  writes: string[];
  logs: string[];
  failed: () => boolean;
} {
  const writes: string[] = [];
  const logs: string[] = [];
  let clock = Date.parse(state.now);
  let failed = false;
  // Each PR's head as its listing gives it, for `gh pr view`.
  const listedHeads = new Map(
    state.lists
      .flat()
      .map((each) => each as { number: number; headRefOid: string })
      .map((each) => [each.number, each.headRefOid]),
  );
  const ciOf = (head: string): CiState => {
    const later = state.ciFrom;
    const ci = later !== undefined && clock >= Date.parse(later.at) ? later.ci : state.ci;
    return ci[head] ?? { id: 0, state: "NONE" };
  };
  const answer = (args: readonly string[], env?: Readonly<Record<string, string>>): string => {
    const line = args.join(" ");
    const changes = /^(pr merge|issue create|issue edit)| -X /.test(line);
    if (changes) {
      if (state.failingOnce?.test(line)) {
        state.failingOnce = undefined;
        throw new Error("GraphQL: refused\nmore");
      }
      if (state.failing?.test(line)) throw new Error("GraphQL: refused\nmore");
      const token = env?.GH_TOKEN === undefined ? "" : ` [GH_TOKEN=${env.GH_TOKEN}]`;
      writes.push(`${line.split("\n")[0] ?? ""}${token}`);
      return "";
    }
    if (line.startsWith("issue list")) {
      return JSON.stringify(
        state.issueBody === undefined ? [] : [{ number: 1523, title: "Stuck pull requests" }],
      );
    }
    if (line.startsWith("api repos/{owner}/{repo}/issues/1523 "))
      return `${state.issueBody ?? ""}\n`;
    if (line.startsWith("pr list")) {
      const list = state.lists.length > 1 ? state.lists.shift() : state.lists[0];
      return JSON.stringify(list ?? []);
    }
    const compare = /compare\/main\.\.\.([0-9a-f]{40})/.exec(line);
    if (compare) return `${state.behind[compare[1] ?? ""] ?? 0}\n`;
    const checks = /commits\/([0-9a-f]{40})\/check-runs/.exec(line);
    if (checks) {
      const passed = state.passed?.[checks[1] ?? ""];
      return JSON.stringify(
        passed === undefined ? [] : [{ conclusion: "success", completed_at: passed }],
      );
    }
    const files = /pulls\/(\d+)\/files/.exec(line);
    if (files) return (state.files?.[Number(files[1])] ?? ["src/a.ts"]).join("\n");
    if (line.startsWith("pr view") && line.includes("headRefOid")) {
      const number = Number(args[2]);
      return JSON.stringify({
        state: "OPEN",
        headRefOid: state.heads?.[number] ?? listedHeads.get(number),
        autoMergeRequest: state.disarmed?.includes(number) ? null : { mergeMethod: "SQUASH" },
      });
    }
    if (line.startsWith("pr view")) {
      return JSON.stringify({ state: state.states?.shift() ?? "OPEN" });
    }
    if (line.startsWith("api repos/{owner}/{repo}/commits/main ")) return `${"c".repeat(40)}\n`;
    if (/pulls\/\d+ --jq \.head\.sha/.test(line)) return `${state.newHead ?? NEW_HEAD}\n`;
    throw new Error(`Unexpected gh call: ${line}`);
  };
  const io: Io = {
    gh: (args) => answer(args),
    ghWith: (env) => (args) => answer(args, env),
    ciOf,
    waitForCi: ciOf,
    now: () => new Date(clock),
    pause: (ms) => {
      clock += ms;
    },
    env: state.env ?? {},
    log: (line) => logs.push(line),
    fail: () => {
      failed = true;
    },
  };
  return { io, writes, logs, failed: () => failed };
}

describe("making the move on GitHub", () => {
  const green: CiState = { id: 9, state: "SUCCESS" };
  const behind2106 = { ...pr2106, autoMergeEnabledAt: "2026-12-07T11:40:00Z" };

  it("re-arms with REARM_TOKEN, records it, and makes the next move once it has merged", () => {
    const { io, writes, logs } = fakeIo({
      lists: [[listed(pr2128), listed(behind2106)], [listed(behind2106)]],
      behind: { [HEAD_2128]: 0, [HEAD_2106]: 1 },
      ci: { [HEAD_2128]: green, [HEAD_2106]: green, [NEW_HEAD]: { id: 77, state: "WAITING" } },
      passed: { [HEAD_2128]: "2026-12-07T11:53:42Z" },
      issueBody: "The report.",
      states: ["OPEN", "MERGED"],
      env: { GH_TOKEN: "job-token", REARM_TOKEN: "rearm-token" },
      now: "2026-12-07T12:05:42Z",
    });
    runQueue({ dryRun: false }, io);
    const record = rearmBlock([{ pr: 2128, head: HEAD_2128, at: "2026-12-07T12:05:42.000Z" }]);
    // Recorded first, then off, then on pinned to the head it checked.
    expect(writes).toEqual([
      `api -X PATCH repos/{owner}/{repo}/issues/1523 -f body=The report.`,
      "pr merge 2128 --disable-auto [GH_TOKEN=rearm-token]",
      `pr merge 2128 --auto --squash --match-head-commit ${HEAD_2128} [GH_TOKEN=rearm-token]`,
      `api -X PUT repos/{owner}/{repo}/pulls/2106/update-branch -f expected_head_sha=${HEAD_2106}`,
      "api -X POST repos/{owner}/{repo}/actions/runs/77/approve",
    ]);
    expect(logs).toContain("#2128 merged: the queue's next move follows.");
    expect(logs).toContain("Approved CI run 77.");
    // The record is the body's block (the write above shows its first line).
    expect(logs).toContain('Recorded the re-arm in the pinned issue "Stuck pull requests".');
    expect(
      withRearm(
        "The report.",
        { pr: 2128, head: HEAD_2128, at: "2026-12-07T12:05:42.000Z" },
        at("2026-12-07T12:05:42Z"),
      ),
    ).toBe(`The report.\n\n${record}\n`);
  });

  it("re-arms with the job's token when there's no REARM_TOKEN, and leaves an unmerged PR to people", () => {
    const { io, writes, logs } = fakeIo({
      lists: [[listed(pr2128)]],
      behind: { [HEAD_2128]: 0 },
      ci: { [HEAD_2128]: green },
      passed: { [HEAD_2128]: "2026-12-07T11:53:42Z" },
      issueBody: "The report.",
      env: { GH_TOKEN: "job-token", REARM_TOKEN: "" },
      now: "2026-12-07T12:05:42Z",
    });
    runQueue({ dryRun: false }, io);
    expect(writes.slice(1, 3)).toEqual([
      "pr merge 2128 --disable-auto [GH_TOKEN=job-token]",
      `pr merge 2128 --auto --squash --match-head-commit ${HEAD_2128} [GH_TOKEN=job-token]`,
    ]);
    expect(logs.at(-1)).toBe(
      '#2128 hasn\'t merged 3 minutes after its re-arm: the pinned issue "Stuck pull requests" lists it for people.',
    );
  });

  it("doesn't re-arm a head the issue's block already has", () => {
    const { io, writes } = fakeIo({
      lists: [[listed(pr2128)]],
      behind: { [HEAD_2128]: 0 },
      ci: { [HEAD_2128]: green },
      passed: { [HEAD_2128]: "2026-12-07T11:53:42Z" },
      issueBody: `The report.\n\n${rearmBlock([{ pr: 2128, head: HEAD_2128, at: "2026-12-07T12:05:42Z" }])}`,
      now: "2026-12-07T13:07:00Z",
    });
    runQueue({ dryRun: false }, io);
    expect(writes).toEqual([]);
  });

  /** PR 2128, CLEAN and green for 12 minutes: due its re-arm. */
  const due = (more: Partial<FakeState> = {}) =>
    fakeIo({
      lists: [[listed(pr2128)]],
      behind: { [HEAD_2128]: 0 },
      ci: { [HEAD_2128]: green },
      passed: { [HEAD_2128]: "2026-12-07T11:53:42Z" },
      issueBody: "The report.",
      now: "2026-12-07T12:05:42Z",
      ...more,
    });

  it("makes the issue when there's none, before it re-arms", () => {
    const { io, writes } = due({ issueBody: undefined });
    runQueue({ dryRun: false }, io);
    expect(writes[0]).toMatch(/^issue create --title Stuck pull requests --body Written each hour/);
    expect(writes[1]).toBe("pr merge 2128 --disable-auto");
  });

  it("doesn't re-arm when it can't record the re-arm, as the next run would re-arm it again", () => {
    const { io, writes, logs } = due({ failing: /issues\/1523/ });
    runQueue({ dryRun: false }, io);
    expect(writes).toEqual([]);
    expect(logs).toContain(
      `::warning::Couldn't record #2128's re-arm in "Stuck pull requests", so it isn't re-armed: GraphQL: refused`,
    );
  });

  it("tries turning auto-merge on once more, and fails the run and takes the record back if it can't", () => {
    const { io, writes, logs, failed } = due({ failing: /--auto --squash/ });
    runQueue({ dryRun: false }, io);
    expect(writes).toEqual([
      "api -X PATCH repos/{owner}/{repo}/issues/1523 -f body=The report.",
      "pr merge 2128 --disable-auto",
      // The record taken back out: the body as it was, with an empty block.
      "api -X PATCH repos/{owner}/{repo}/issues/1523 -f body=The report.",
    ]);
    expect(logs).toContain(
      "::warning::#2128's auto-merge didn't go on again: GraphQL: refused. Trying once more.",
    );
    expect(logs).toContain(
      "::error::#2128's auto-merge didn't go on again: GraphQL: refused. Turn it on: gh pr merge 2128 --auto --squash",
    );
    expect(failed()).toBe(true);
  });

  it("re-arms when auto-merge goes on at the second try", () => {
    const { io, writes, failed } = due({ failingOnce: /--auto --squash/ });
    runQueue({ dryRun: false }, io);
    expect(writes.slice(0, 3)).toEqual([
      "api -X PATCH repos/{owner}/{repo}/issues/1523 -f body=The report.",
      "pr merge 2128 --disable-auto",
      `pr merge 2128 --auto --squash --match-head-commit ${HEAD_2128}`,
    ]);
    expect(failed()).toBe(false);
  });

  it("leaves a PR whose head or arming changed since the queue looked, as a reviewer's may have", () => {
    for (const more of [{ heads: { 2128: NEW_HEAD } }, { disarmed: [2128] }]) {
      const { io, writes, logs } = due(more);
      runQueue({ dryRun: false }, io);
      expect(writes).toEqual([]);
      expect(logs).toContain(
        "#2128 changed since the queue looked (its head, arming or state): it isn't re-armed.",
      );
    }
  });

  it("takes a re-arm back out of the block, and leaves a body without one as it is", () => {
    const one = { pr: 2128, head: HEAD_2128, at: "2026-12-07T12:05:42Z" };
    const other = { pr: 2106, head: HEAD_2106, at: "2026-12-07T11:05:42Z" };
    expect(withoutRearm(`The report.\n\n${rearmBlock([one, other])}\n`, one)).toBe(
      `The report.\n\n${rearmBlock([other])}\n`,
    );
    expect(withoutRearm("The report.", one)).toBe("The report.");
  });

  it("changes nothing on a dry run, and says what it would do", () => {
    const held = queued(40, { head: NEW_HEAD });
    for (const lists of [[[listed(pr2128)]], [[listed(behind2106)]], [[listed(held)]]]) {
      const { io, writes, logs } = fakeIo({
        lists,
        behind: { [HEAD_2128]: 0, [HEAD_2106]: 1, [NEW_HEAD]: 0 },
        ci: { [HEAD_2128]: green, [HEAD_2106]: green, [NEW_HEAD]: { id: 5, state: "WAITING" } },
        passed: { [HEAD_2128]: "2026-12-07T11:53:42Z" },
        issueBody: "The report.",
        now: "2026-12-07T12:05:42Z",
      });
      runQueue({ dryRun: true }, io);
      expect(writes).toEqual([]);
      expect(logs.length).toBeGreaterThan(1);
    }
  });

  it("tries the next candidate when GitHub can't merge main into one", () => {
    const docs = queued(30, { behindBy: 1, autoMergeEnabledAt: "2026-12-07T11:00:00Z" });
    const { io, writes, logs } = fakeIo({
      lists: [[listed(behind2106), listed(docs)]],
      behind: { [HEAD_2106]: 1, [docs.head]: 1 },
      ci: { [HEAD_2106]: green, [docs.head]: green, [NEW_HEAD]: { id: 0, state: "HELD" } },
      files: { 30: ["docs/a.md", "spec/b.md", "README.md"] },
      failing: /pulls\/30\/update-branch/,
      now: "2026-12-07T12:05:42Z",
    });
    runQueue({ dryRun: false }, io);
    expect(writes).toEqual([
      `api -X PUT repos/{owner}/{repo}/pulls/2106/update-branch -f expected_head_sha=${HEAD_2106}`,
    ]);
    expect(logs).toContain("#30 couldn't take main (a conflict): its stream resolves it.");
    expect(logs.at(-1)).toMatch(/^::warning::A CI run for b{40} is held for approval/);
  });

  /** 7 Dec: 2107 failed at 10:35:06, and the queue looks at 10:36:06. */
  function heldAt2107(ciFrom?: FakeState["ciFrom"]) {
    const { io, writes, logs } = fakeIo({
      lists: [[listed(pr2107), listed(pr2106)]],
      behind: { [HEAD_2107]: 0, [HEAD_2106]: 1 },
      ci: { [HEAD_2107]: { id: 47793700660, state: "FAILURE" }, [HEAD_2106]: green },
      heads: { 2107: HEAD_2107 },
      ...(ciFrom === undefined ? {} : { ciFrom }),
      now: "2026-12-07T10:36:06Z",
    });
    const gh = io.gh;
    const withRun: Gh = (args) =>
      args[1] === "repos/{owner}/{repo}/actions/runs/47793700660"
        ? "2026-12-07T10:35:06Z\n"
        : gh(args);
    return { io: { ...io, gh: withRun }, writes, logs };
  }

  it("holds, reading when the failed run ended, and updates the next PR once the hold is over", () => {
    const { io, writes, logs } = heldAt2107();
    runQueue({ dryRun: false }, io);
    expect(logs).toContain(
      "#2107 failed CI (FAILURE) 1 min ago on an up-to-date head: holding the queue 14 more min for its stream (15 min after a failure).",
    );
    expect(logs).toContain(
      "Watching #2107 until 2026-12-07 10:50 UTC: the queue looks again then, or as soon as it, its CI or main changes.",
    );
    // Nothing changes GitHub until 10:50:06, when the hold is over.
    expect(writes).toEqual([
      `api -X PUT repos/{owner}/{repo}/pulls/2106/update-branch -f expected_head_sha=${HEAD_2106}`,
    ]);
    expect(io.now().toISOString()).toBe("2026-12-07T10:50:06.000Z");
  });

  it("looks again as soon as a held PR's CI is re-run, and waits for it", () => {
    const rerun = { [HEAD_2107]: { id: 47793700660, state: "RUNNING" as const } };
    const { io, writes, logs } = heldAt2107({ at: "2026-12-07T10:44:00Z", ci: rerun });
    runQueue({ dryRun: false }, io);
    expect(logs).toContain("#2107, its CI or main has changed: looking at the queue again.");
    expect(logs.at(-1)).toBe("#2107 is in flight (RUNNING): waiting for its CI.");
    expect(writes).toEqual([]);
    expect(io.now().toISOString()).toBe("2026-12-07T10:44:06.000Z");
  });

  it("watches a green PR until its re-arm is due, then re-arms it", () => {
    const { io, writes, logs } = fakeIo({
      lists: [[listed(pr2128)]],
      behind: { [HEAD_2128]: 0 },
      ci: { [HEAD_2128]: green },
      passed: { [HEAD_2128]: "2026-12-07T11:53:42Z" },
      issueBody: "The report.",
      states: ["MERGED"],
      now: "2026-12-07T11:58:42Z",
    });
    runQueue({ dryRun: false }, io);
    expect(logs).toContain(
      "Watching #2128 until 2026-12-07 12:03 UTC: the queue looks again then, or as soon as it, its CI or main changes.",
    );
    expect(writes.slice(1, 3)).toEqual([
      "pr merge 2128 --disable-auto",
      `pr merge 2128 --auto --squash --match-head-commit ${HEAD_2128}`,
    ]);
    expect(logs).toContain("#2128 merged: the queue's next move follows.");
  });

  it("reads the release pull request by its label as well as its branch", () => {
    const release = { ...pr2128, branch: "chore/release" };
    const { io, writes } = fakeIo({
      lists: [[listed(release, ["autorelease: pending"])]],
      behind: { [HEAD_2128]: 0 },
      ci: { [HEAD_2128]: green },
      passed: { [HEAD_2128]: "2026-12-07T11:53:42Z" },
      now: "2026-12-07T14:00:00Z",
    });
    runQueue({ dryRun: false }, io);
    expect(writes).toEqual([]);
  });
});

describe("the workflow that runs it", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/merge-queue.yml", import.meta.url),
    "utf8",
  );
  const jobs = ciJobs(workflow);

  it("decides in this script, a dry run included", () => {
    expect(workflow).toContain("node tools/src/merge-queue.ts $DRY_RUN");
    expect(workflow).toContain(
      'node tools/src/merge-queue.ts --report-section "$RUNNER_TEMP/re-armed.md"',
    );
  });

  it("gives the report a concurrency group of its own, so a replaced run doesn't skip its hour", () => {
    expect(workflow).not.toMatch(/^concurrency:/m);
    expect(jobs.get("next")).toContain("\n    concurrency:\n      group: merge-queue\n");
    expect(jobs.get("report")).toContain("\n    concurrency:\n      group: merge-queue-report\n");
  });

  it("reads the re-arms again just before it writes the body, after the rows' calls", () => {
    const write = workflow.slice(workflow.indexOf("- name: Write the report"));
    const again = write.indexOf(
      'node tools/src/merge-queue.ts --report-section "$RUNNER_TEMP/re-armed-now.md"',
    );
    expect(again).toBeGreaterThan(write.indexOf('done <<< "$prs"'));
    expect(again).toBeLessThan(write.indexOf("gh issue edit"));
  });

  it("writes the report after the queue's move, so a re-arm's record isn't lost", () => {
    expect(needsOf(jobs.get("report"))).toEqual(["next"]);
  });
});
