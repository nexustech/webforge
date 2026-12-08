import { BUDGET } from "@webforge/tools/lib/ci-runs";
import type { GhAsync } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import { linesOf, main, parseSteps, parseWork, report } from "./ci-openings.js";

/** What listing ci-openings' 1,000 runs costs: its 10 pages. */
const RUN_LIST_CALLS = 10;

describe("main's budget (#1903)", () => {
  const RUN = 46957789553;
  const E2E = { conclusion: "success", name: "E2E (windows-latest, export)" };

  /** A `gh` answering as GitHub would for `runs` runs of `jobs` E2E jobs each, counting calls. */
  function fakeGh(runs: number, jobs: number, remaining = 5000) {
    const asked: string[][] = [];
    const gh: GhAsync = async (args) => {
      asked.push([...args]);
      const [command, path = ""] = args;
      if (path === "rate_limit") return `${remaining}\n1796261837\n`;
      if (command === "run") {
        return JSON.stringify(
          Array.from({ length: runs }, (_, at) => ({
            databaseId: RUN + at,
            conclusion: "success",
          })),
        );
      }
      if (path.includes("/jobs?")) {
        return JSON.stringify({
          total: jobs,
          jobs: Array.from({ length: jobs }, (_, at) => ({ ...E2E, id: at + 1 })),
        });
      }
      return "E2E (windows-latest, export)\tTests\t2026-12-02T10:00:00Z [work] Opening the example: 3.50 CPU-s of 9.4, 2100 ms of 30000\n";
    };
    return { gh, asked };
  }

  it("reads each log in one call, and says how many it made", async () => {
    const { gh, asked } = fakeGh(2, 3);
    const printed: string[] = [];
    await main(["--since", "2026-12-02"], {
      gh,
      pause: async () => undefined,
      print: (line) => printed.push(line),
    });

    const logs = asked.filter((args) => args.at(-1)?.endsWith("/logs"));
    expect(logs).toHaveLength(6);
    expect(logs[0]).toEqual([
      "api",
      "--allow-escape-sequences",
      "repos/{owner}/{repo}/actions/jobs/1/logs",
    ]);
    // The run list's 10 pages, a job list a run and a call a log.
    expect(printed[0]).toBe(
      `From 2 runs of ci.yml and 6 E2E jobs, in ${RUN_LIST_CALLS + 2 + 6} GitHub API calls.`,
    );
  });

  it("stops before reading a log when the logs would pass the budget, and runs with --max-calls", async () => {
    const { gh, asked } = fakeGh(10, 80);
    const run = (more: string[] = []) =>
      main(["--since", "2026-12-02", ...more], {
        gh,
        pause: async () => undefined,
        print: () => undefined,
      });

    await expect(run()).rejects.toThrow(
      `Reading the logs of 800 E2E jobs would take 800 more GitHub API calls, ${RUN_LIST_CALLS + 10 + 800} in all, past the budget of ${BUDGET.calls}`,
    );
    expect(asked.filter((args) => args.at(-1)?.endsWith("/logs"))).toHaveLength(0);

    await expect(run(["--max-calls", "900"])).resolves.toBeUndefined();
  });

  it("stops before its first call when the hour's calls left wouldn't keep the reserve", async () => {
    const { gh, asked } = fakeGh(1, 1, BUDGET.calls + BUDGET.reserve - 1);
    await expect(main(["--since", "2026-12-02"], { gh, print: () => undefined })).rejects.toThrow(
      `${BUDGET.calls + BUDGET.reserve - 1} of the hour's GitHub API calls are left, shared by every session here`,
    );
    expect(asked).toEqual([
      ["api", "rate_limit", "--jq", ".resources.core.remaining, .resources.core.reset"],
    ]);
  });
});

const SOURCE = { run: "46567120213", job: "E2E (windows-latest, app-3)" };

// Lines as CI's logs print them (job, step and time first), from run 46567120213.
const STEPS =
  "E2E (windows-latest, app-3)\tElectron E2E tests\t2026-11-30T21:04:11.1234567Z [steps] Salon / Beauty: Each step after Create, its ms (and when it ended, after Create): make the file 2270.4 (+2310), flush the new file 1262 (+3572), move into place 0.5 (+3573), check the new file 7.8 (+3581), image 1 of 9 138.6 (+3722)";
const WORK =
  "E2E (windows-latest, app-3)\tElectron E2E tests\t2026-11-30T00:50:41.5353566Z [work] Opening the Café / Restaurant site: 3.65 CPU-s of 5.4 (CI's on win32 × 1.00, calibration 0.172 CPU-s) (Tab 1.93, Utility (Webforge canvas styles) 0.95, Browser 0.62, GPU 0.15, Utility (Network Service) 0.00), 1915 ms of 30000";

describe("parseSteps", () => {
  it("reads what was opened and each step's ms, names with spaces and numbers included", () => {
    expect(parseSteps(STEPS, SOURCE)).toEqual({
      ...SOURCE,
      what: "Salon / Beauty",
      steps: [
        { step: "make the file", ms: 2270.4 },
        { step: "flush the new file", ms: 1262 },
        { step: "move into place", ms: 0.5 },
        { step: "check the new file", ms: 7.8 },
        { step: "image 1 of 9", ms: 138.6 },
      ],
    });
  });

  it("reads names that hold a colon, as #1625's split steps did", () => {
    const line =
      "[steps] Trades: Each step after Create, its ms (and when it ended, after Create): make the file: its first write 19.5 (+64), first commit 25.9 (+91)\r";
    expect(parseSteps(line, SOURCE)?.steps).toEqual([
      { step: "make the file: its first write", ms: 19.5 },
      { step: "first commit", ms: 25.9 },
    ]);
  });

  it("skips a line with no steps, and any other line", () => {
    expect(parseSteps("[steps] Shop: Main timed no steps after Create.", SOURCE)).toBeUndefined();
    expect(parseSteps(WORK, SOURCE)).toBeUndefined();
  });
});

describe("parseWork", () => {
  it("reads an opening's CPU-seconds and wall clock, each with its budget", () => {
    expect(parseWork(WORK, SOURCE)).toEqual({
      ...SOURCE,
      what: "Opening the Café / Restaurant site",
      cpuSeconds: 3.65,
      cpuBudget: 5.4,
      wallMs: 1915,
      wallBudget: 30000,
    });
  });

  it("reads a line calibrated again, and one with processes that exited", () => {
    const again =
      "[work] Opening the example: 9.61 CPU-s of 9.38 (CI's on darwin × 1.29, calibration 0.283 CPU-s): over; again: of 8.88 (CI's on darwin × 1.22, calibration 0.268 CPU-s): over (Tab 5.00), 4120 ms of 30000; exited meanwhile, not counted: Utility";
    expect(parseWork(again, SOURCE)).toMatchObject({
      what: "Opening the example",
      cpuSeconds: 9.61,
      cpuBudget: 9.38,
      wallMs: 4120,
    });
  });

  it("skips a median's line and any other", () => {
    expect(
      parseWork("[work] Opening the templates' sites: median 1444 ms of 6000, of 5", SOURCE),
    ).toBeUndefined();
    expect(parseWork(STEPS, SOURCE)).toBeUndefined();
  });
});

describe("linesOf", () => {
  it("finds both kinds of line in a log, with Windows' line ends", () => {
    const found = linesOf(`setup\r\n${STEPS}\r\n${WORK}\r\ndone`, SOURCE);
    expect(found.steps).toHaveLength(1);
    expect(found.work).toHaveLength(1);
  });
});

describe("report", () => {
  const quick = (what: string, ms: number) =>
    parseSteps(
      `[steps] ${what}: Each step after Create, its ms (and when it ended, after Create): make the file ${ms} (+${ms}), move into place 0.5 (+${ms})`,
      SOURCE,
    );

  it("gives each step's spread, and lists the openings with a slow step, slowest first", () => {
    const openings = [quick("Shop", 7), quick("Trades", 250), quick("Consultant", 1500)].filter(
      (each) => each !== undefined,
    );
    const text = report(openings, []);
    expect(text).toContain("| make the file | 3 | 250 | 1,500 | 1,500 |");
    expect(text).toContain("| move into place | 3 | 0.5 | 0.5 | 0.5 |");
    expect(text).toContain(
      "**A step over 200 ms:** 2 openings (66.7%). **Over 1000 ms:** 1 (33.3%).",
    );
    expect(text.indexOf("- Consultant: make the file 1,500")).toBeLessThan(
      text.indexOf("- Trades: make the file 250"),
    );
    expect(text).toContain("(run 46567120213, E2E (windows-latest, app-3))");
  });

  it("gives each opening's cost against its budget, and counts its misses", () => {
    const cost = parseWork(WORK, SOURCE);
    const over = parseWork(
      "[work] Opening the Café / Restaurant site: 6.05 CPU-s of 5.4 (CI's on win32 × 1.00) (Tab 3.00), 2000 ms of 30000",
      SOURCE,
    );
    if (cost === undefined || over === undefined) throw new Error("Not read");
    expect(report([], [cost, over])).toContain(
      "| Opening the Café / Restaurant site | 2 | 4.85 | 6.05 | 6.05 | 112% | 1,958 | 2,000 | 1 |",
    );
  });

  it("lists the 20 slowest, and counts the rest", () => {
    const openings = Array.from({ length: 23 }, (_, at) => quick(`Site ${at}`, 300 + at)).filter(
      (each) => each !== undefined,
    );
    const text = report(openings, []);
    expect(text).toContain("- Site 22: make the file 322");
    expect(text).toContain("- Site 3: make the file 303");
    expect(text).not.toContain("- Site 2: make the file");
    expect(text).toContain("- and 3 more");
  });

  it("says when it found nothing", () => {
    expect(report([], [])).toBe("**Openings with steps:** 0. **With a cost:** 0.\n");
  });
});
