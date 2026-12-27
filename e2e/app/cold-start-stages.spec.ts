import { expect, test } from "@playwright/test";
import { explainSteps, type Stages } from "../perf/cold-start-stages.js";

// What a cold start over its budget says (#2992), with made-up launches: no app is launched. The
// check itself is `perf/cold-start.perf.ts`, and which systems it fails on `budget.spec.ts`.

/** A launch as CI's Windows runner usually makes it: each stage's time after the launch. */
const USUAL: Stages = {
  processStart: 21,
  mainEntry: 182,
  ready: 229,
  ipcRegistered: 264,
  siteOpened: 286,
  windowCreated: 302,
  navigationStart: 324,
  firstPaint: 700,
  firstContentfulPaint: 700,
  domInteractive: 631,
  domContentLoaded: 789,
  firstRender: 1855,
  canvasStyled: 2192,
};

/** The usual launch with `ms` added before `from`, so to it and every stage after it. */
function withWait(from: keyof Stages, ms: number): Stages {
  const start = USUAL[from] ?? 0;
  return Object.fromEntries(
    Object.entries(USUAL).map(([stage, at]) => [stage, at >= start ? at + ms : at]),
  );
}

/** Each step's row: its name and its cells. */
function rows(text: string): Map<string, string[]> {
  return new Map(
    text.split("\n").map((line) => [line.slice(0, 26).trim(), line.slice(26).trim().split(/\s+/)]),
  );
}

test("names the step that grew, and shows the rest as usual", () => {
  const text = explainSteps(Array(4).fill(withWait("ipcRegistered", 900)), "win32");
  expect(text).toContain("Grew most: IPC handlers registered, 935 ms, usually 35 (+900, ×26.7)");
  const table = rows(text);
  expect(table.get("IPC handlers registered")).toEqual(["935", "35", "+900", "×26.7"]);
  expect(table.get("first render")).toEqual(["1066", "1066", "0", "×1.0"]);
  expect(table.get("styled canvas")).toEqual(["337", "337", "0", "×1.0"]);
});

test("shows one ratio on every step of a slow runner, and says to run the job again", () => {
  const slow = Object.fromEntries(
    Object.entries(USUAL).map(([stage, at]) => [stage, at * 1.4]),
  ) as Stages;
  const text = explainSteps(Array(4).fill(slow), "win32");
  const ratios = [...rows(text).values()].map((cells) => cells[3]);
  expect(ratios.filter((ratio) => ratio === "×1.4")).toHaveLength(11);
  expect(text).toMatch(/same ratio: the runner was slow\. Re-run the job/);
});

test("takes each step's median, so one stalled launch doesn't name a step", () => {
  const launches = [USUAL, USUAL, withWait("ready", 5_000), USUAL];
  expect(rows(explainSteps(launches, "win32")).get("ready")).toEqual(["47", "47", "0", "×1.0"]);
});

test("says when the usual times were taken", () => {
  expect(explainSteps([USUAL], "win32")).toMatch(/^Usual times: CI's Windows runner, .+ \d{4}$/m);
});

test("cuts the launch into steps that add up to it, with no usual times off Windows", () => {
  const text = explainSteps([USUAL], "darwin");
  expect(text).not.toMatch(/usual/i);
  const [, ...steps] = [...rows(text).values()];
  expect(steps).toHaveLength(11);
  expect(steps.reduce((sum, [ms]) => sum + Number(ms), 0)).toBe(USUAL.canvasStyled);
});
