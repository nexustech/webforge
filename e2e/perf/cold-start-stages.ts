import { median } from "../app/budget.js";

// The stages of a cold start (`cold-start.perf.ts`, #891), and what a start over its budget says
// about them (#2992): each step, on Windows beside its usual time, so whoever reads a failed night
// can tell a step that grew from a runner that was slow. Apart from the spec, so its unit tests
// (`app/cold-start-stages.spec.ts`) launch no app.

/**
 * Each stage of a start-up, in order, how the table names it, and the stage its step is timed
 * from, as the review's table has them: the main process's from the stage before, the editor's
 * from its page's navigation, but `DOMContentLoaded` from `domInteractive`: the editor's scripts
 * loading and running, which #893 measured a code cache against.
 */
export const STAGES = [
  ["processStart", "process started", undefined],
  ["mainEntry", "main's code runs", "processStart"],
  ["ready", "ready", "mainEntry"],
  ["ipcRegistered", "IPC handlers registered", "ready"],
  ["siteOpened", "site opened", "ipcRegistered"],
  ["windowCreated", "window created", "siteOpened"],
  ["navigationStart", "page navigation", "windowCreated"],
  ["firstPaint", "first paint", "navigationStart"],
  ["firstContentfulPaint", "first contentful paint", "navigationStart"],
  ["domInteractive", "domInteractive", "navigationStart"],
  ["domContentLoaded", "DOMContentLoaded", "domInteractive"],
  ["firstRender", "first render", "navigationStart"],
  ["canvasStyled", "styled canvas", "navigationStart"],
] as const;

export type Stage = (typeof STAGES)[number][0];

/** Each stage's time after the launch, in ms; a stage that didn't happen is left out. */
export type Stages = Partial<Record<Stage, number>>;

/** The paints, which fall inside other steps: the rest follow one another. */
type Paint = "firstPaint" | "firstContentfulPaint";

/**
 * How long each step usually takes on CI's Windows runner, in ms, each from the stage before it:
 * the medians of the later launches' medians over `main`'s 19 full runs of {@link USUAL_TAKEN}.
 * They explain a miss and never decide one. To take them again, read `launches` in the
 * `cold-start.json` of `main`'s `perf-results-windows-latest` artifacts, and change the dates too.
 */
const USUAL_MS: Readonly<Record<Exclude<Stage, Paint>, number>> = {
  processStart: 21,
  mainEntry: 161,
  ready: 47,
  ipcRegistered: 35,
  siteOpened: 22,
  windowCreated: 16,
  navigationStart: 22,
  domInteractive: 307,
  domContentLoaded: 158,
  firstRender: 1_066,
  canvasStyled: 337,
};

/** When {@link USUAL_MS} was measured, for the table to say how old it is. */
const USUAL_TAKEN = "10–27 Dec 2026";

/**
 * What a miss says about `launches`, on `platform` (by default this one's): each step's median,
 * from the stage before it, so the steps add up to about the whole. On Windows each is beside its
 * usual time, after the step that grew most, and with what to do about it.
 */
export function explainSteps(
  launches: readonly Stages[],
  platform: string = process.platform,
): string {
  const steps: { label: string; now: number; usual: number }[] = [];
  let before: Stage | undefined;
  for (const [stage, label] of STAGES) {
    if (stage === "firstPaint" || stage === "firstContentfulPaint") continue;
    const from = before;
    const times = launches.map(
      (launch) => (launch[stage] ?? Number.NaN) - (from === undefined ? 0 : (launch[from] ?? 0)),
    );
    steps.push({ label, now: median(times), usual: USUAL_MS[stage] });
    before = stage;
  }

  const row = (label: string, ...cells: readonly string[]) =>
    `${label.padEnd(26)}${cells.map((cell) => cell.padStart(8)).join("")}`;
  const ms = (value: number) => `${Math.round(value)}`;
  if (platform !== "win32") {
    return [
      row("ms after the step before", "now"),
      ...steps.map(({ label, now }) => row(label, ms(now))),
    ].join("\n");
  }

  const more = (step: { now: number; usual: number }) => Math.round(step.now - step.usual);
  const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);
  const times = (step: { now: number; usual: number }) => `×${(step.now / step.usual).toFixed(1)}`;
  const [most] = steps.toSorted((a, b) => more(b) - more(a));
  return [
    ...(most === undefined
      ? []
      : [
          `Grew most: ${most.label}, ${ms(most.now)} ms, usually ${most.usual} (${signed(more(most))}, ${times(most)})`,
        ]),
    `Usual times: CI's Windows runner, ${USUAL_TAKEN}`,
    row("ms after the step before", "now", "usual", "more", "ratio"),
    ...steps.map((step) =>
      row(step.label, ms(step.now), `${step.usual}`, signed(more(step)), times(step)),
    ),
    "Every step up by about the same ratio: the runner was slow. Re-run the job, and note both figures on the issue the nightly run opened, or on a new one.",
    "One step up, the rest as usual: Webforge got slower there. Look at what merged since the last night that passed.",
  ].join("\n");
}
