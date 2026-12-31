import { expect, test } from "@playwright/test";
import {
  type Budget,
  budgetVerdict,
  checkWork,
  expectMedianWithin,
  expectWorkWithin,
  median,
  overBudgetWarning,
  timeForRun,
  type Work,
} from "./budget.js";

// The openings' budgets, with made-up openings: no app is launched.
// - The median of a spec's openings (#569): Windows' backstop catches a hang only (#561), so the
//   median catches a wait added to every opening, while one stalled opening doesn't move it.
// - An opening's CPU budget (#1466): over it, an opening is judged again against a budget
//   calibrated then, and the line says both.

// They hold their budgets in a run that slows the app too (#3037), as no app is launched. Put back
// after each, for the next file this worker runs.
const slowdown = process.env.WEBFORGE_E2E_CPU_SLOWDOWN;
test.beforeEach(() => {
  delete process.env.WEBFORGE_E2E_CPU_SLOWDOWN;
});
test.afterEach(() => {
  if (slowdown !== undefined) process.env.WEBFORGE_E2E_CPU_SLOWDOWN = slowdown;
  else delete process.env.WEBFORGE_E2E_CPU_SLOWDOWN;
});

/** Six openings as a Windows runner's usual job made them (#561). */
const USUAL = [1237, 1351, 1288, 1460, 1108, 1575];

test("fails when every opening waits a few seconds more (#569)", () => {
  const waited = USUAL.map((wallMs) => wallMs + 5_000);
  expect(() => expectMedianWithin(waited, 6_000, "Opening")).toThrow(/median took \d+ ms/);
});

test("passes one opening that stalled, as Windows' runners do (#561)", () => {
  const stalled = [21_547, ...USUAL.slice(1)];
  expect(() => expectMedianWithin(stalled, 6_000, "Opening")).not.toThrow();
});

test("leaves a median of too few openings unchecked: a fresh worker's, after a failed test", () => {
  const afterFailure = [21_547, 9_000, ...USUAL.slice(0, 1)];
  expect(() => expectMedianWithin(afterFailure, 6_000, "Opening")).not.toThrow();
});

test("takes a median of the middle one, or halfway between the middle two (#2992)", () => {
  expect(median([40, 10, 100, 20])).toBe(30);
  expect(median([40, 10, 20])).toBe(20);
});

/** An opening that cost `cpuSeconds` in `wallMs`. */
const work = (cpuSeconds: number, wallMs = 1_500): Work => ({
  cpuSeconds,
  wallMs,
  exited: [],
  byProcess: [["Tab", cpuSeconds]],
});

/** A budget of `cpuSeconds`, from a calibration of `calibration` CPU-s. */
const budget = (cpuSeconds: number, calibration: number): Budget => ({
  cpuSeconds,
  wallMs: 6_000,
  source: `calibration ${calibration}`,
});

/** A stand-in for calibrating again, which counts its calls. */
function recalibrated(to: Budget) {
  let calls = 0;
  return {
    again: async () => {
      calls += 1;
      return to;
    },
    calls: () => calls,
  };
}

test("passes an opening within its budget, without calibrating again", async () => {
  const second = recalibrated(budget(7, 0.29));
  const verdict = await checkWork(work(3.1), budget(4.4, 0.163), "Opening", second.again);
  expect(verdict.failure).toBeUndefined();
  expect(second.calls()).toBe(0);
  expect(verdict.line).toBe(
    "Opening: 3.10 CPU-s of 4.4 (calibration 0.163) (Tab 3.10), 1500 ms of 6000",
  );
});

test("passes an opening over its budget but within one calibrated again, and says both", async () => {
  const second = recalibrated(budget(7.04, 0.29));
  const verdict = await checkWork(work(5.22), budget(4.4, 0.163), "Opening", second.again);
  expect(verdict.failure).toBeUndefined();
  expect(second.calls()).toBe(1);
  expect(verdict.line).toContain(
    "5.22 CPU-s of 4.4 (calibration 0.163): over; again: of 7.04 (calibration 0.29): within",
  );
});

test("fails an opening over both budgets, naming both", async () => {
  const second = recalibrated(budget(4.6, 0.17));
  const verdict = await checkWork(work(5.22), budget(4.4, 0.163), "Opening", second.again);
  expect(verdict.line).toContain("again: of 4.6 (calibration 0.17): over");
  expect(verdict.failure).toBe(
    "Opening cost 5.22 CPU-s, over its 4.4 (calibration 0.163), and over 4.6 (calibration 0.17) calibrated again",
  );
});

test("gives no second verdict where calibrating again doesn't change the budget, as off CI", async () => {
  const second = recalibrated(budget(4.4, 0.163));
  const verdict = await checkWork(work(5.22), budget(4.4, 0.163), "Opening", second.again);
  expect(second.calls()).toBe(1);
  expect(verdict.line).not.toContain("again");
  expect(verdict.failure).toBe("Opening cost 5.22 CPU-s, over its 4.4 (calibration 0.163)");
});

test("fails an opening over its budget when there is no calibrating again", async () => {
  const verdict = await checkWork(work(5.22), budget(4.4, 0.163), "Opening");
  expect(verdict.failure).toBe("Opening cost 5.22 CPU-s, over its 4.4 (calibration 0.163)");
});

test("fails an opening over its wall-clock backstop, whatever its CPU", async () => {
  const second = recalibrated(budget(7, 0.29));
  const verdict = await checkWork(work(2, 6_500), budget(4.4, 0.163), "Opening", second.again);
  expect(second.calls()).toBe(0);
  expect(verdict.failure).toBe("Opening took 6500 ms, over its 6000 ms backstop");
});

test("gives a time limit as it is on CI, and times the local factor off it (#1690)", () => {
  /** `timeForRun(ms)` with CI and the local factor set as given, then put back. */
  const timeWith = (ci: string | undefined, scale: string | undefined, ms: number) => {
    const saved = { ci: process.env.CI, scale: process.env.WEBFORGE_E2E_CPU_SCALE };
    const set = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    set("CI", ci);
    set("WEBFORGE_E2E_CPU_SCALE", scale);
    try {
      return timeForRun(ms);
    } finally {
      set("CI", saved.ci);
      set("WEBFORGE_E2E_CPU_SCALE", saved.scale);
    }
  };

  expect(timeWith("true", undefined, 240_000)).toBe(240_000);
  expect(timeWith(undefined, undefined, 240_000)).toBe(720_000);
  expect(timeWith(undefined, "2", 10_000)).toBe(20_000);
});

test("holds no budget while the app is slowed on purpose, and waits longer (#3037)", async () => {
  const waited = USUAL.map((wallMs) => wallMs + 5_000);
  const openings = () => expectMedianWithin(waited, 6_000, "Opening");
  const opening = () => expectWorkWithin(work(5.22), budget(4.4, 0.163), "Opening");
  expect(openings).toThrow(/median took/);
  await expect(opening()).rejects.toThrow(/cost 5.22 CPU-s/);
  const limit = timeForRun(300);
  process.env.WEBFORGE_E2E_CPU_SLOWDOWN = "3";
  expect(openings).not.toThrow();
  await opening();
  expect(timeForRun(300)).toBe(3 * limit);
  // A slip in its value slows nothing, so it lets nothing off.
  process.env.WEBFORGE_E2E_CPU_SLOWDOWN = "3x";
  expect(openings).toThrow(/median took/);
});

// The performance suite's figures (#2386): over budget, a figure fails its test on Windows and
// Linux, and is reported only on macOS, whose runner's speed varies twofold.

test("fails a figure over its budget on Windows and Linux, and says so", () => {
  for (const platform of ["win32", "linux"]) {
    const verdict = budgetVerdict(180, 100, "undo p95 (ms)", { platform });
    expect(verdict.gates).toBe(true);
    expect(verdict.over).toBe("undo p95 (ms): 180, over its budget of under 100");
  }
});

test("reports a figure over its budget on macOS without failing it (#2386)", () => {
  const verdict = budgetVerdict(180, 100, "undo p95 (ms)", { platform: "darwin" });
  expect(verdict.gates).toBe(false);
  expect(verdict.over).toBe(
    "undo p95 (ms): 180, over its budget of under 100; reported only on macOS (#2386)",
  );
});

test("counts a figure at its budget as over it, and one under as within", () => {
  expect(budgetVerdict(100, 100, "jump (ms)", { platform: "win32" }).over).toBeDefined();
  const within = budgetVerdict(99.96, 100, "jump (ms)", { platform: "win32" });
  expect(within.over).toBeUndefined();
  expect(within.line).toBe("[budget] jump (ms): 99.96, under 100 wanted");
});

test("prints a figure to a tenth, and gives a miss's detail in its note and its failure", () => {
  const verdict = budgetVerdict(3103.4567, 3000, "Café: the median opening (ms)", {
    platform: "win32",
    detail: "each one's steps:\n3103 ms: make the file 17.2",
  });
  expect(verdict.line).toBe("[budget] Café: the median opening (ms): 3103.5, under 3000 wanted");
  expect(verdict.over).toMatch(/under 3000\neach one's steps:\n3103 ms/);
  expect(verdict.message).toBe(
    "Café: the median opening (ms)\neach one's steps:\n3103 ms: make the file 17.2",
  );
});

test("throws on a figure that isn't a measurement, on every system", () => {
  for (const platform of ["win32", "darwin"]) {
    for (const broken of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      expect(() => budgetVerdict(broken, 100, "undo p95 (ms)", { platform })).toThrow(
        /isn't a measurement/,
      );
    }
  }
});

test("escapes a note for GitHub's warning, so its lines and percents survive", () => {
  expect(overBudgetWarning("redo: 100% over\nsteps\r")).toBe(
    "::warning title=Over budget::redo: 100%25 over%0Asteps%0D",
  );
  expect(overBudgetWarning("1 of 2", "Near its limit")).toBe(
    "::warning title=Near its limit::1 of 2",
  );
});
