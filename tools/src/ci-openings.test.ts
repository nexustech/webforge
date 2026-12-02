import { describe, expect, it } from "vitest";
import {
  cutShort,
  isE2eJob,
  linesOf,
  parseSteps,
  parseWork,
  RUN_LIMIT,
  readJobs,
  report,
  spread,
} from "./ci-openings.js";

describe("cutShort", () => {
  it("says the list was cut when gh gave as many runs as asked, cancelled ones included", () => {
    // 1,000 listed, 40 of them cancelled: what's read is 960, but older runs were left out.
    expect(cutShort(RUN_LIMIT)).toBe(true);
    expect(cutShort(RUN_LIMIT - 1)).toBe(false);
  });
});

describe("readJobs", () => {
  it("reads every page's jobs, one object a line, with Windows' line ends", () => {
    const paged = [
      '{"conclusion":"success","id":143213688130,"name":"Changes"}',
      '{"conclusion":"failure","id":143213731352,"name":"E2E (ubuntu-latest, app-1)"}',
      "",
      '{"conclusion":null,"id":143213731999,"name":"E2E (windows-latest, app-3)"}',
    ].join("\r\n");
    expect(readJobs(paged)).toEqual([
      { id: 143213688130, name: "Changes", conclusion: "success" },
      { id: 143213731352, name: "E2E (ubuntu-latest, app-1)", conclusion: "failure" },
      { id: 143213731999, name: "E2E (windows-latest, app-3)", conclusion: null },
    ]);
  });

  it("reads nothing from nothing, and fails on a line that isn't a job", () => {
    expect(readJobs("")).toEqual([]);
    expect(() => readJobs('{"id":"one"}')).toThrow();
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

describe("spread", () => {
  it("gives the count, median, 90th percentile and largest", () => {
    expect(spread([5, 1, 3, 2, 4, 6, 7, 8, 9, 10])).toEqual({
      count: 10,
      median: 5.5,
      p90: 10,
      max: 10,
    });
    expect(spread([3, 1, 2])).toEqual({ count: 3, median: 2, p90: 3, max: 3 });
  });

  it("gives zeros for nothing", () => {
    expect(spread([])).toEqual({ count: 0, median: 0, p90: 0, max: 0 });
  });
});

describe("isE2eJob", () => {
  it("takes the E2E suite's jobs, on one system when asked", () => {
    expect(isE2eJob("E2E (windows-latest, app-3)")).toBe(true);
    expect(isE2eJob("E2E (windows-latest, app-3)", "windows")).toBe(true);
    expect(isE2eJob("E2E (macos-latest, app-3)", "windows")).toBe(false);
    expect(isE2eJob("Storybook (editor-ui, 1/3)")).toBe(false);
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
