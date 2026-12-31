import { readFileSync } from "node:fs";
import { SUITE_MINUTES } from "@webforge/tools/e2e-groups";
import { ciJobs, stepOf } from "@webforge/tools/lib/ci-jobs.test-helper";
import type { TimedJob } from "@webforge/tools/lib/ci-runs";
import type { GhAsync } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import {
  headroomReport,
  JOB_LIMITS,
  longTests,
  type RunJobs,
  slowestTimes,
  timeOf,
} from "./ci-headroom.js";
import { main } from "./e2e-durations.js";
import { FULL_JOB } from "./full-pass.js";

const START = Date.parse("2026-12-30T02:35:00Z");
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();
const SUITES = ["Electron E2E tests", "The exported site's tests"];

/** A job of `minutes`, whose suite, for one that has one, took `suite` of them. */
const job = (name: string, minutes: number, conclusion = "success", suite = minutes): TimedJob => {
  const step = SUITES[name.startsWith("Exported") ? 1 : 0] ?? "";
  return {
    id: 1,
    name,
    conclusion,
    started_at: at(0),
    completed_at: at(minutes),
    steps: [{ name: step, conclusion, started_at: at(0), completed_at: at(suite) }],
  };
};

/** One job of each kind, each taking a minute, as a night has them, with `others` in their place. */
const night = (run: number, ...others: TimedJob[]): RunJobs => {
  const all = [
    ...["Changes", "Dependency audit", "Help pages", "Secrets (macos-latest)", "Check"],
    ...["Scaffolds", "Unit tests (ubuntu-latest, 1/3)", "Coverage (ubuntu-latest)"],
    ...["E2E (windows-latest, app-1)", "Exported site (Chromium)", "Packaged app (macos-latest)"],
    ...["Storybook (axe and screenshots, 1/6)", "File transfer servers (FTPS, SFTP)"],
    ...["Benchmarks", FULL_JOB],
  ].map((name) => job(name, 1));
  const kept = all.filter((each) => !others.some((other) => other.name === each.name));
  return { run, jobs: [...kept, ...others] };
};

describe("JOB_LIMITS", () => {
  const jobs = ciJobs(
    readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"),
  );
  /** The jobs that aren't measured: they say how the others went. */
  const LAST = ["passed", "report-nightly"];
  const nameOf = (text: string) => /\n {4}name: (.+)/.exec(text)?.[1] ?? "";
  const measured = [...jobs].filter(([id]) => !LAST.includes(id));

  it("has every job of ci.yml, by its name there", () => {
    expect(measured.length).toBeGreaterThan(10);
    const names = Object.values(JOB_LIMITS).map((limit) => limit.name);
    for (const [id, text] of measured) {
      expect(
        names.filter((name) => nameOf(text).startsWith(name)),
        id,
      ).toHaveLength(1);
    }
    for (const id of Object.keys(JOB_LIMITS)) expect(jobs.has(id), id).toBe(true);
  });

  it("has each one's timeout-minutes", () => {
    for (const [id, text] of measured) {
      const limit = Object.values(JOB_LIMITS).find((each) => nameOf(text).startsWith(each.name));
      const written = /\n {4}timeout-minutes: (.+)/.exec(text)?.[1] ?? "";
      const [most, least = most] = written.match(/\b\d+\b/g) ?? [];
      const minutes = limit?.minutes;
      const read =
        typeof minutes === "function"
          ? [minutes("x (macos-latest, 1/6)"), minutes("x (ubuntu-latest, 1/3)")]
          : [minutes, minutes];
      // e2e-linux and its export share e2e's entry, whose macOS limit they never meet.
      expect(id.startsWith("e2e-linux") ? read[1] : read[0], id).toBe(Number(most));
      expect(read[1], id).toBe(Number(least));
    }
  });

  it("knows a full run's Storybook parts, each with a part of the matrix", () => {
    const text = jobs.get("visual") ?? "";
    const [full, pull] = [...text.matchAll(/'\[(\d)\]'/g)].map(([, count]) => Number(count));
    const shards = [...text.matchAll(/'(\[1, [\d, ]+\])'/g)].map(([, list = ""]) =>
      JSON.parse(list),
    );
    expect(shards.map((list) => list.length)).toEqual([full, pull]);
    expect(timeOf(job(`Storybook (axe and screenshots, 1/${full})`, 1))?.limit).toBe(60);
    expect(timeOf(job(`Storybook (axe and screenshots, 1/${pull})`, 1))?.limit).toBe(30);
  });

  it("names the steps Playwright's own limit stops", () => {
    expect(stepOf(jobs.get("e2e-linux"), "Electron E2E tests")).toContain("pnpm e2e");
    const exported = stepOf(jobs.get("export-browsers"), "The exported site's tests");
    expect(exported).toContain("playwright test");
    expect(JOB_LIMITS.e2e?.suite).toBe(SUITES[0]);
    expect(JOB_LIMITS["export-browsers"]?.suite).toBe(SUITES[1]);
  });
});

describe("timeOf", () => {
  it("measures a job against its own limit, and a suite against Playwright's", () => {
    const unit = job("Unit tests (ubuntu-latest, 1/3)", 10);
    expect(timeOf(unit)).toEqual({ minutes: 10, limit: 20, stopped: false });
    const part = job("E2E (windows-latest, app-1)", 25, "success", 20);
    expect(timeOf(part)).toEqual({ minutes: 20, limit: SUITE_MINUTES.windows, stopped: false });
    expect(timeOf(job("E2E (macos-latest, app-1)", 25))?.limit).toBe(SUITE_MINUTES.macos);
    expect(timeOf(job("Storybook (axe and screenshots, 1/6)", 40))?.limit).toBe(60);
    expect(timeOf(job("Storybook (axe and screenshots, 1/3)", 20))?.limit).toBe(30);
  });

  it("says a job or a suite stopped at its limit, and passes over one cancelled before it", () => {
    const storybook = "Storybook (axe and screenshots, 1/6)";
    expect(timeOf(job(storybook, 60.1, "cancelled"))?.stopped).toBe(true);
    expect(timeOf(job(storybook, 12, "cancelled"))).toBeUndefined();
    expect(timeOf(job("E2E (ubuntu-latest, app-1)", 28, "failure", 26.1))?.stopped).toBe(true);
    expect(timeOf(job("E2E (ubuntu-latest, app-1)", 28, "failure", 9))?.stopped).toBe(false);
  });

  it("passes over a job that failed before its tests, and one that didn't run", () => {
    expect(
      timeOf({ ...job("E2E (ubuntu-latest, app-1)", 3, "failure"), steps: [] }),
    ).toBeUndefined();
    expect(timeOf(job("Benchmarks", 0, "skipped"))).toBeUndefined();
    expect(timeOf(job("CI passed", 1))).toBeUndefined();
  });
});

describe("slowestTimes", () => {
  it("takes each job's slowest run", () => {
    const { slowest, unmeasured } = slowestTimes([
      night(3, job("Benchmarks", 10)),
      night(2, job("Benchmarks", 30)),
    ]);
    expect(unmeasured).toEqual([]);
    expect(slowest[0]).toMatchObject({ name: "Benchmarks", minutes: 30, run: 2 });
  });

  it("leaves out the names a job had before it was split, a full run's apart from the rest's", () => {
    const pull = { run: 4, jobs: [job("Storybook (axe and screenshots, 1/3)", 20)] };
    const before = night(1, job("Storybook (axe and screenshots, 1/3)", 65));
    const { slowest } = slowestTimes([pull, night(3), before]);
    const storybook = slowest.filter((each) => each.name.startsWith("Storybook"));
    expect(storybook.map(({ name, minutes }) => [name.slice(-4), minutes])).toEqual([
      ["1/3)", 20],
      ["1/6)", 1],
    ]);
  });

  it("names a kind of job with no run, and a job only ever cancelled early", () => {
    const { jobs } = night(1, job("Scaffolds", 2, "cancelled"));
    const rest = jobs.filter((each) => each.name !== "Benchmarks");
    // Its matrix was never worked out: no job of its own.
    const unfilled = job(`Coverage (${"${"}{ matrix.os }})`, 0, "cancelled");
    expect(slowestTimes([{ run: 1, jobs: [...rest, unfilled] }]).unmeasured).toEqual([
      "Benchmarks",
      "Scaffolds",
    ]);
  });
});

describe("headroomReport", () => {
  const report = (...others: TimedJob[]) => headroomReport([night(7, ...others)], []);

  it("names jobs from two thirds of their limit, and is content up to 75%", () => {
    const { lines, problems } = report(job("Benchmarks", 30), job("Check", 9.9));
    expect(problems).toEqual([]);
    expect(lines).toContain("  Benchmarks: 30.0 of 40 minutes, 75.0%, in run 7");
    expect(lines).toContain("  14 others took less.");
    expect(report(job("Benchmarks", 30.1)).problems).toEqual(["1 job took over 75% of the limit"]);
  });

  it("finds fault with one stopped at its limit, and one with no run", () => {
    const { lines, problems } = report(
      job("Benchmarks", 40, "cancelled"),
      job("Scaffolds", 1, "cancelled"),
    );
    expect(problems).toEqual(["1 job stopped at the limit", "1 job had no run to measure"]);
    expect(lines).toContain("  Benchmarks: 40.0 of 40 minutes, 100.0%, in run 7, stopped there");
    expect(lines).toContain("  Scaffolds: no run to measure.");
  });
});

describe("longTests", () => {
  it("reads each from the logs once, at its longest, the nearest its limit first", () => {
    const log = (job: string, ...lines: string[]) => ({
      job,
      log: lines.map((line) => `2026-12-30T02:45:19.3595864Z ${line}`).join("\r\n"),
    });
    expect(
      longTests([
        log("L", "Long test: 31 s of its 60 s limit: a", "Long test: 100 s of its 180 s limit: b"),
        log("M", "Long test: 58.2 s of its 60 s limit: a", "  ✓ 1 [app] › c (45.0s)"),
      ]),
    ).toEqual([
      // With the job it was slowest in: slow on macOS alone isn't slow everywhere.
      { title: "a", seconds: 58.2, limit: 60, job: "M" },
      { title: "b", seconds: 100, limit: 180, job: "L" },
    ]);
  });
});

describe("pnpm e2e-durations --check", () => {
  /** GitHub with nights 1 to 4 and pull request 9, whose Benchmarks took `minutes`. */
  function fakeGh(minutes: number) {
    const calls: string[] = [];
    const gh: GhAsync = async (args) => {
      const joined = args.join(" ");
      calls.push(joined);
      if (joined.startsWith("api rate_limit")) return "5000\n1796261837\n";
      if (joined.startsWith("run list")) {
        const runs = joined.includes("--event schedule") ? [4, 3, 2, 1] : [9];
        return JSON.stringify(runs.map((id) => ({ databaseId: id, conclusion: "cancelled" })));
      }
      const run = Number(/runs\/(\d+)\/jobs/.exec(joined)?.[1]);
      if (run) {
        const jobs = run === 9 ? [job("Check", 1)] : night(run, job("Benchmarks", minutes)).jobs;
        const own = jobs.map((each, index) => ({ ...each, id: run * 100 + index }));
        return JSON.stringify({ total: own.length, jobs: own });
      }
      const log = Number(/jobs\/(\d+)\/logs/.exec(joined)?.[1]);
      return `Long test: ${30 + Math.floor(log / 100)} s of its 60 s limit: slow\n`;
    };
    return { gh, calls };
  }

  it("reports every job and the last three nights' long tests, and writes nothing", async () => {
    const { gh, calls } = fakeGh(1);
    const printed: string[] = [];
    let wrote = false;
    await main(["--check"], {
      gh,
      print: (line) => printed.push(line),
      write: () => {
        wrote = true;
      },
    });
    expect(wrote).toBe(false);
    expect(printed[0]).toContain("each one's slowest of 5 runs");
    expect(printed).toContain("  34 of 60 s, 56.7%, in Unit tests (ubuntu-latest, 1/3): slow");
    // The jobs that run tests: 5 a night, of three nights.
    const logs = calls.filter((call) => call.includes("/logs"));
    expect(logs).toHaveLength(15);
    expect(logs.some((call) => call.includes("jobs/1"))).toBe(false);
    expect(printed.at(-1)).toMatch(/^Measured in \d+ GitHub API calls; .+ is unchanged\.$/);
  });

  it("fails when a job is over", async () => {
    const { gh } = fakeGh(39);
    await expect(main(["--check"], { gh, print: () => undefined })).rejects.toThrow(
      "1 job took over 75% of the limit.",
    );
  });
});
