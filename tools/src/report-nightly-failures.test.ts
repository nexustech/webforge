import type { Gh } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import {
  actionFor,
  type Comment,
  failedJobs,
  failedTests,
  type Issue,
  issueBody,
  issueTitle,
  type Job,
  jobLog,
  jobMarker,
  LABELS,
  mergesSince,
  parseArgs,
  type Run,
  reportNightlyFailures,
  runComment,
  runMarker,
} from "./report-nightly-failures.js";

const RUN: Run = {
  head_sha: "a".repeat(40),
  created_at: "2026-12-08T02:31:00Z",
  html_url: "https://github.com/o/r/actions/runs/7",
};

function job(name: string, conclusion: string | null, id = 1): Job {
  return { id, name, conclusion, url: `https://github.com/o/r/actions/runs/7/job/${id}` };
}

describe("failedJobs", () => {
  it("takes failed, timed-out and cancelled jobs, not CI passed or this report", () => {
    const jobs = [
      job("E2E (macos-latest, app-2)", "failure"),
      job("Unit tests (windows-latest, 3/3)", "timed_out"),
      job("Performance (macos-latest)", "cancelled"),
      job("E2E (windows-latest, app-1)", "success"),
      job("Bench", "skipped"),
      job("Visual", null),
      job("CI passed", "failure"),
      job("Report nightly failures", "failure"),
    ];
    expect(failedJobs(jobs).map((failed) => failed.name)).toEqual([
      "E2E (macos-latest, app-2)",
      "Unit tests (windows-latest, 3/3)",
      "Performance (macos-latest)",
    ]);
  });
});

describe("a night that only CI passed turns red (#2910)", () => {
  it("reports CI passed itself, as a job was skipped by mistake or its own step failed", () => {
    const passed = job("CI passed", "failure");
    const jobs = [job("Check", "success"), job("Benchmarks", "skipped"), passed];
    expect(failedJobs([...jobs, job("Report nightly failures", "failure")])).toEqual([passed]);
  });
});

describe("failedTests", () => {
  it("lists Playwright's failed tests, under its N failed line, with time stamps taken off", () => {
    const log = [
      "2026-12-08T20:54:04.7336190Z     Error: expect(locator).toHaveText(expected) failed",
      "2026-12-08T20:54:04.7357660Z   2 failed",
      "2026-12-08T20:54:04.7358660Z     [app] › app/type-to-edit.spec.ts:99:1 › types ? into selected text ",
      "2026-12-08T20:54:04.7359640Z     [app] › app/type-to-edit.spec.ts:139:1 › starts editing ",
      "2026-12-08T20:54:04.7360870Z   115 passed (17.5m)",
      "2026-12-08T20:54:04.7360870Z     [app] › app/not-listed.spec.ts:1:1 › after the list",
    ].join("\n");
    expect(failedTests(log)).toEqual([
      "[app] › app/type-to-edit.spec.ts:99:1 › types ? into selected text",
      "[app] › app/type-to-edit.spec.ts:139:1 › starts editing",
    ]);
  });

  it("lists Vitest's FAIL lines once each, with their colours taken off", () => {
    const fail =
      "2026-12-05T02:46:49.8684569Z \u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m \u001b[30m\u001b[43m @webforge/test-utils \u001b[49m\u001b[39m src/sources.test.ts\u001b[2m > \u001b[22mfinds files";
    expect(failedTests([fail, "\r", fail].join("\n"))).toEqual([
      "@webforge/test-utils src/sources.test.ts > finds files",
    ]);
  });

  it("names none in a log without either", () => {
    expect(failedTests("The action 'Install browsers' has timed out after 10 minutes.")).toEqual(
      [],
    );
  });
});

describe("runComment", () => {
  it("names the job, the run, the day, the attempt, the commit and the tests", () => {
    const body = runComment({
      runId: 7,
      attempt: 2,
      run: RUN,
      job: job("E2E (macos-latest, app-2)", "failure", 9),
      tests: ["[app] › app/a.spec.ts:1:1 › uses `code`"],
      merged: undefined,
    });
    expect(body.startsWith(runMarker(7))).toBe(true);
    expect(body).toContain("`E2E (macos-latest, app-2)` failed in the nightly run on `main`");
    expect(body).toContain(
      "of 8 Dec 2026, attempt 2: [run 7](https://github.com/o/r/actions/runs/7)",
    );
    expect(body).toContain("[the job](https://github.com/o/r/actions/runs/7/job/9)");
    expect(body).toContain(`at ${"a".repeat(9)}.`);
    expect(body).toContain("- `[app] › app/a.spec.ts:1:1 › uses 'code'`");
  });

  it("says how a job ended that didn't fail, and that its log names no test", () => {
    const body = runComment({
      runId: 7,
      attempt: 1,
      run: RUN,
      job: job("Performance (macos-latest)", "cancelled"),
      tests: [],
      merged: undefined,
    });
    expect(body).toContain("`Performance (macos-latest)` ended cancelled");
    expect(body).toContain("Its log names no failed test");
  });

  it("lists at most 20 tests, and says how many more", () => {
    const tests = Array.from({ length: 23 }, (_, index) => `test ${index}`);
    const body = runComment({
      runId: 7,
      attempt: 1,
      run: RUN,
      job: job("J", "failure"),
      tests,
      merged: undefined,
    });
    expect(body).toContain("- `test 19`");
    expect(body).not.toContain("- `test 20`");
    expect(body).toContain("- and 3 more");
  });
});

describe("what was merged since the job last passed (#2910)", () => {
  const MAC = "E2E (macos-latest, app-2)";
  const night = (id: number) => ({
    id,
    head_sha: String(id).repeat(40),
    created_at: `2026-12-0${id}T02:31:00Z`,
  });
  const said = (merged: ReturnType<ReturnType<typeof mergesSince>> | "unread") =>
    runComment({ runId: 7, attempt: 1, run: RUN, job: job(MAC, "failure"), tests: [], merged });

  /** The nights 7 (this one), 6, 5 and 4: the job ran only the audit, failed, then passed. */
  function fakeGh(titles: readonly string[], total = titles.length) {
    const calls: string[] = [];
    const jobs: Record<string, Job[]> = {
      6: [job("Dependency audit", "success")],
      5: [job(MAC, "failure"), job("Check", "success")],
      4: [job(MAC, "success"), job("Check", "success")],
    };
    const gh: Gh = ([, path = ""]) => {
      calls.push(path);
      if (path.includes("event=schedule"))
        return [7, 6, 5, 4].map((n) => JSON.stringify(night(n))).join("\n");
      const run = /runs\/(\d)\/jobs/.exec(path)?.[1];
      if (run !== undefined)
        return (jobs[run] ?? []).map((each) => JSON.stringify(each)).join("\n");
      return JSON.stringify({ total, titles });
    };
    return { gh, calls };
  }

  it("looks past a night that ran only the audit, and one it failed in", () => {
    const { gh, calls } = fakeGh(["fix(a): one (#1)", "feat(b): two for @someone (#2)"]);
    const since = mergesSince(7, RUN, gh);
    const body = said(since(MAC));
    expect(calls.at(-1)).toContain(`compare/${"4".repeat(40)}...${RUN.head_sha}`);
    expect(body).toContain(
      "Merged since it last passed, on the night of 4 Dec 2026 (444444444): 2.\n- fix(a): one (#1)\n- feat(b): two for @\u200bsomeone (#2)",
    );
    // Another job has its own last pass, and no night's jobs are read twice.
    since("Check");
    expect(calls.at(-1)).toContain(`compare/${"5".repeat(40)}...`);
    expect(calls.filter((call) => call.includes("runs/5/jobs"))).toHaveLength(1);
  });

  it("lists the newest 50, and says how many came before", () => {
    const titles = Array.from({ length: 60 }, (_, at) => `chore: ${at}`);
    const body = said(mergesSince(7, RUN, fakeGh(titles).gh)(MAC));
    expect(body).toContain("- chore: 59");
    expect(body).not.toContain("- chore: 9\n");
    expect(body).toContain("- and 10 before them");
  });

  it("says when nothing was merged, no night had it pass, or GitHub couldn't be read", () => {
    expect(said(mergesSince(7, RUN, fakeGh([]).gh)(MAC))).toContain("Nothing has been merged");
    const none = mergesSince(7, RUN, fakeGh([]).gh)("E2E (ubuntu-latest, app-4)");
    expect(none).toBeUndefined();
    expect(said(none)).toContain("It passed in none of the last 14 nightly runs");
    expect(said("unread")).toContain("GitHub couldn't be read");
  });
});

describe("the issue", () => {
  it("carries the job's marker, a Cause line, and asks for the investigation first", () => {
    const body = issueBody("E2E (macos-latest, app-2)");
    expect(body.startsWith(jobMarker("E2E (macos-latest, app-2)"))).toBe(true);
    expect(body).toContain("**Cause:** unknown.");
    expect(issueTitle("E2E (macos-latest, app-2)")).toBe(
      "ci: E2E (macos-latest, app-2) failed in the nightly run on main",
    );
    expect(LABELS).toEqual(["type/bug", "found-by/ci"]);
  });

  it("asks for a quarantine in the form of the test's kind, as `pnpm quarantines` counts (#2473)", () => {
    const body = issueBody("Unit tests (windows-latest, 1/3)");

    expect(body).toContain("`test.fixme` with this issue's number for a Playwright test");
    expect(body).toContain("`it.skip`/`it.skipIf` under a `// Quarantined … (#N)` comment");
    expect(body).toContain("its entry in `QUARANTINED_SCREENSHOTS` for a story's screenshot");
  });

  it("quotes the job's name in its marker, so one name can't match another's", () => {
    expect(jobMarker('a "b"')).toBe('<!-- nightly-failure job="a \\"b\\"" -->');
    expect(jobMarker("app-10").includes(jobMarker("app-1"))).toBe(false);
  });
});

describe("actionFor", () => {
  const failed = job("E2E (macos-latest, app-2)", "failure");
  const issues: Issue[] = [
    { number: 5, body: `${jobMarker("E2E (macos-latest, app-1)")}\nOther.` },
    { number: 6, body: `${jobMarker("E2E (macos-latest, app-2)")}\nThis one.` },
  ];

  it("comments on the open issue for the job", () => {
    expect(actionFor({ job: failed, runId: 7, body: "B", issues, commentsOf: () => [] })).toEqual({
      kind: "comment",
      issue: 6,
      body: "B",
    });
  });

  it("edits this run's comment on a re-run, rather than adding another", () => {
    const comments: Comment[] = [
      { id: 40, body: `${runMarker(6)}\nThe night before.` },
      { id: 41, body: `${runMarker(7)}\nAttempt 1.` },
    ];
    expect(
      actionFor({ job: failed, runId: 7, body: "B", issues, commentsOf: () => comments }),
    ).toEqual({ kind: "edit", issue: 6, comment: 41, body: "B" });
  });

  it("opens an issue when none is open for the job", () => {
    const action = actionFor({
      job: job("Secrets (windows-latest)", "failure"),
      runId: 7,
      body: "B",
      issues,
      commentsOf: () => [],
    });
    expect(action).toEqual({
      kind: "open",
      title: issueTitle("Secrets (windows-latest)"),
      body: issueBody("Secrets (windows-latest)"),
      comment: "B",
    });
  });
});

describe("reportNightlyFailures", () => {
  /** A `gh` that answers from `answers` by the call's first two words, and records each call. */
  function fakeGh(answers: Record<string, string | Error>): { gh: Gh; calls: string[][] } {
    const calls: string[][] = [];
    const gh: Gh = (args) => {
      calls.push([...args]);
      const path = args[0] === "api" ? args.find((arg) => arg.includes("/")) : args[0];
      const method = args.includes("-X") ? `${args[args.indexOf("-X") + 1]} ` : "";
      const key = Object.keys(answers).find((pattern) => `${method}${path}`.endsWith(pattern));
      const answer = key === undefined ? "" : answers[key];
      if (answer instanceof Error) throw answer;
      return answer ?? "";
    };
    return { gh, calls };
  }
  const jobsOut = [
    JSON.stringify(job("E2E (macos-latest, app-2)", "failure", 11)),
    JSON.stringify(job("Secrets (windows-latest)", "failure", 12)),
    JSON.stringify(job("CI passed", "failure", 13)),
  ].join("\n");

  it("comments on a known job's issue and opens one for a new job", () => {
    const { gh, calls } = fakeGh({
      "actions/runs/7": JSON.stringify(RUN),
      "attempts/1/jobs": jobsOut,
      issue: JSON.stringify({ number: 6, body: jobMarker("E2E (macos-latest, app-2)") }),
      "issues/6/comments": "",
      "jobs/11/logs": "  1 failed\n    [app] › app/a.spec.ts:1:1 › a",
      "jobs/12/logs": new Error("gone"),
      "POST repos/{owner}/{repo}/issues": "31\n",
    });
    const lines = reportNightlyFailures({ runId: 7, attempt: 1, dryRun: false }, gh);
    expect(lines).toEqual([
      "Done: comment on #6 that E2E (macos-latest, app-2) failed.",
      "Done: open an issue for Secrets (windows-latest).",
      "Done: comment on #31 that Secrets (windows-latest) failed.",
    ]);
    const opened = calls.find((call) => call.includes("POST") && call[3]?.endsWith("/issues"));
    expect(opened).toContain(`labels[]=type/bug`);
    expect(opened).toContain(`labels[]=found-by/ci`);
    const onSix = calls.find(
      (call) => call.includes("POST") && call.includes("repos/{owner}/{repo}/issues/6/comments"),
    );
    expect(onSix?.find((arg) => arg.startsWith("body="))).toContain("app/a.spec.ts:1:1");
  });

  it("only says what it would do on a dry run", () => {
    const { gh, calls } = fakeGh({
      "actions/runs/7": JSON.stringify(RUN),
      "attempts/1/jobs": jobsOut,
      issue: "",
    });
    const lines = reportNightlyFailures({ runId: 7, attempt: 1, dryRun: true }, gh);
    expect(lines).toEqual([
      "Would open an issue for E2E (macos-latest, app-2).",
      "Would comment on the new issue that E2E (macos-latest, app-2) failed.",
      "Would open an issue for Secrets (windows-latest).",
      "Would comment on the new issue that Secrets (windows-latest) failed.",
    ]);
    expect(calls.some((call) => call.includes("-X"))).toBe(false);
  });

  it("goes on past a change GitHub refuses, with a warning", () => {
    const { gh } = fakeGh({
      "actions/runs/7": JSON.stringify(RUN),
      "attempts/1/jobs": jobsOut,
      issue: JSON.stringify({ number: 6, body: jobMarker("E2E (macos-latest, app-2)") }),
      "POST repos/{owner}/{repo}/issues/6/comments": new Error("HTTP 403\nmore"),
      "POST repos/{owner}/{repo}/issues": "31",
    });
    const lines = reportNightlyFailures({ runId: 7, attempt: 1, dryRun: false }, gh);
    expect(lines[0]).toBe(
      "::warning::Couldn't comment on #6 that E2E (macos-latest, app-2) failed: HTTP 403",
    );
    expect(lines).toContain("Done: open an issue for Secrets (windows-latest).");
  });

  it("goes on past a read GitHub refuses for one job, with a warning", () => {
    const { gh } = fakeGh({
      "actions/runs/7": JSON.stringify(RUN),
      "attempts/1/jobs": jobsOut,
      issue: JSON.stringify({ number: 6, body: jobMarker("E2E (macos-latest, app-2)") }),
      "issues/6/comments": new Error("HTTP 502\nmore"),
      "POST repos/{owner}/{repo}/issues": "31",
    });
    const lines = reportNightlyFailures({ runId: 7, attempt: 1, dryRun: false }, gh);
    expect(lines).toEqual([
      "::warning::Couldn't report E2E (macos-latest, app-2): HTTP 502",
      "Done: open an issue for Secrets (windows-latest).",
      "Done: comment on #31 that Secrets (windows-latest) failed.",
    ]);
  });

  it("says so when no job failed", () => {
    const { gh } = fakeGh({
      "actions/runs/7": JSON.stringify(RUN),
      "attempts/2/jobs": JSON.stringify(job("CI passed", "success")),
    });
    expect(reportNightlyFailures({ runId: 7, attempt: 2, dryRun: false }, gh)).toEqual([
      "No job failed in run 7, attempt 2.",
    ]);
  });
});

describe("jobLog", () => {
  it("lets gh print a log with colour codes in it", () => {
    const calls: string[][] = [];
    const gh: Gh = (args) => {
      calls.push([...args]);
      return "\u001b[31mlog\u001b[39m";
    };
    expect(jobLog(9, gh)).toBe("\u001b[31mlog\u001b[39m");
    expect(calls).toEqual([
      ["api", "--allow-escape-sequences", "repos/{owner}/{repo}/actions/jobs/9/logs"],
    ]);
  });

  it("gives nothing when there's no log", () => {
    const none: Gh = () => {
      throw new Error("HTTP 404");
    };
    expect(jobLog(9, none)).toBe("");
  });
});

describe("parseArgs", () => {
  it("takes the run, the attempt and a dry run", () => {
    expect(parseArgs(["--run", "48", "--attempt", "2", "--dry-run"])).toEqual({
      runId: 48,
      attempt: 2,
      dryRun: true,
    });
    expect(parseArgs(["--run", "48"])).toEqual({ runId: 48, attempt: 1, dryRun: false });
  });

  it("refuses a missing or bad run, and anything else", () => {
    expect(parseArgs([])).toHaveProperty("error");
    expect(parseArgs(["--run", "x"])).toHaveProperty("error");
    expect(parseArgs(["--run", "4", "--other"])).toHaveProperty("error");
  });
});
