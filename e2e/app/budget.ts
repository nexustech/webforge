import type { ElectronApplication } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import { appendStepSummary, workflowCommand } from "@webforge/test-run/workflow-commands";

// Time in tests (ADR 0014, #446, #489). Opening a site in under 3 s (spec/02, F-SITE-1) is the
// product's target, checked by `pnpm e2e:perf` on a quiet machine. Every other run shares its
// machine with whatever else runs (another worktree's checks, an install, CI's neighbours), so it
// checks what a busy machine doesn't move:
// - the work: the CPU time Webforge's processes spend on the operation ({@link measureWork}), set
//   from CI's runners with headroom;
// - a loose wall-clock backstop beside it, for time spent waiting, which costs no CPU (a timer, a
//   lost event, an IPC round trip in series);
// - generous waits ({@link OPEN_WAIT}), so a slow run fails on its budget, never on a wait.
// A run that slows the app on purpose ({@link cpuSlowdown}) prints its figures and holds none of
// them: they'd say how much it was slowed (#3037).
// Nothing is retried. A runner slower than CI's usual ones gets a larger CPU budget, by as much as
// it is slower at a fixed piece of work timed in the same run ({@link calibrate}, #677): one slow
// runner failed every opening on it, though nothing had changed.
//
// The performance suite's figures (`pnpm e2e:perf`, `e2e/perf/`) are held to their budgets through
// {@link holdToBudget}: they gate on Windows and Linux, and are reported only on macOS (#2386),
// whose runner's speed varies twofold within half an hour.

/**
 * How many times slower a run asks for the app's renderer to be (`WEBFORGE_E2E_CPU_SLOWDOWN=3`,
 * `launch.ts`): 1 when it doesn't.
 */
export function cpuSlowdown(): number {
  const rate = Number(process.env.WEBFORGE_E2E_CPU_SLOWDOWN ?? "1");
  // What isn't a number slows nothing, and holds the budgets.
  return rate > 1 ? rate : 1;
}

/** Fails the test over its budget, or, while the app is slowed on purpose, only says so (#3037). */
function failBudget(failure: string): void {
  if (cpuSlowdown() === 1) throw new Error(failure);
  console.log(`[work] not held: the app is slowed on purpose. ${failure}`);
}

/** How long a test waits for what a timed operation shows: far past any budget it checks. */
export const OPEN_WAIT = 30_000;

/**
 * How long one try waits in a loop that tries again (`expect(…).toPass`), such as a click made again
 * until its menu opens. Under `OPEN_WAIT`, which every other check waits, so there's room for more.
 */
export const TRY_WAIT = shortLimit(5_000, "one try of several: the next one needs time as well");

/**
 * How long to look for what shows at this moment, for a failure's message or a sample: what isn't
 * there now is an answer too, so there's nothing to wait for.
 */
export const LOOK_WAIT = shortLimit(400, "asks what shows now, and nothing is an answer");

/**
 * How long a notice may take to close once something has closed it: under the 6 to 40 s after which
 * it closes by itself, which would pass for it.
 */
export const DISMISSED_WAIT = shortLimit(5_000, "a notice closes by itself soon after");

/**
 * How long a test waits for work the system does in its own time, such as Windows' spell checker
 * looking at a typed word (#446): a wait with no budget, slower when the machine is busy.
 */
export const BACKGROUND_WAIT = 45_000;

/**
 * The wait for a check of a change that lands only once main has saved, as `expect`'s options:
 * - what main's copy of the site holds: autosave sends a change after about 2 s with no further
 *   change (P2), and a busy runner's main can take seconds more to answer (PR 1333's Windows run);
 * - a change made after a version is saved (4.6): the first change of an opening that asks
 *   nothing, such as a theme colour or Add to Your Colours (`beforeUnaskedChange`), and every
 *   change confirmed at a site-wide question. A busy runner takes over 5 s to save it (#1147,
 *   #1694, #1928).
 *
 * Generous, as ADR 0014's waits are, so only a change that never arrives fails. Use it for the
 * first check after such a change; the checks after it find the change made.
 */
export const UNTIL_SAVED = { timeout: OPEN_WAIT } as const;

/**
 * The wall-clock backstop for opening a site on CI, by platform: at least twice the slowest opening
 * CI measured, and never under 6 s, twice the product's 3 s. A busy runner doesn't trip it, while
 * a wait added to the path (a timer, a lost event) does, on Linux and macOS. Windows' runners stall
 * now and then with no more CPU spent: openings that cost 2–3 CPU-s took 6.6 and 7.8 s there
 * (#526), and once 21.5 s (#561). Its backstop catches a hang only, as the same code's added wait
 * fails on the other two. See ADR 0014.
 */
const CI_OPEN_WALL_BACKSTOP_MS: Readonly<Record<string, number>> = {
  linux: 6_000,
  win32: 30_000,
  darwin: 6_000,
};

/**
 * The backstop locally, where other work shares the machine: openings took up to 8.4 s there under
 * load. At least CI's for the platform.
 */
const LOCAL_OPEN_WALL_BACKSTOP_MS = 12_000;

/**
 * The CPU time opening a site may cost on CI's runners, across Webforge's processes, by platform:
 * about 30% over the most CI measured, on a usual runner (a slow one's allowance taken out).
 * - Linux and Windows: every E2E job of 26 and 27 Oct 2026 (#526: 31 runs per platform, every
 *   attempt, about 300 openings each): Linux 1.34–3.34 CPU-s, Windows 1.64–4.16.
 * - macOS: every E2E job of 13 and 14 Nov 2026 (#1052: 126 jobs, every attempt, 1,125 openings):
 *   1.23–5.61, a median of 2.59. It was 4.6, from #526's 1.15–3.51, and failed 11 openings in 7
 *   jobs on runners whose openings all cost about twice the usual, in every process, though their
 *   calibration was as usual.
 * A job's openings rise and fall together with the runner it gets. See ADR 0014.
 */
const CI_OPEN_CPU_SECONDS: Readonly<Record<string, number>> = {
  linux: 4.4,
  win32: 5.4,
  darwin: 7.3,
};

/**
 * How long Webforge's main process takes for {@link calibrate}'s work on the slowest of CI's usual
 * runners, by platform, in CPU seconds, so only a runner slower than those that CI's budgets were
 * set on gets more. A runner that takes longer is that much slower, and its opening budget grows with it.
 *
 * From #677's CI runs (31 Oct 2026, 18 E2E jobs, about 1,100 openings): the usual runners took
 * 0.125–0.18 on Linux, 0.11–0.19 on Windows and 0.10–0.22 on macOS, where it varies most within a
 * job. One Linux runner took 0.25, 1.4–2 times the others, and its openings 1.35–1.6 times theirs:
 * a median 3.1 CPU-s for each template, where they took 1.9–2.3.
 */
const CI_CALIBRATION_SECONDS: Readonly<Record<string, number>> = {
  linux: 0.18,
  win32: 0.19,
  darwin: 0.22,
};

/**
 * The most a slow runner can grow the opening budget. An opening three times costlier than usual
 * still fails on a slow runner, as its cost grows by as much as its budget does: CI's budgets are
 * about twice a usual opening (2.0 CPU-s on Linux, 2.3 on macOS, 2.8 on Windows). The limit bounds
 * how far a calibration that stalled on all three tries can loosen the budget of a usual runner.
 */
const MAX_RUNNER_FACTOR = 2;

/** The fixed piece of work {@link calibrate} times: reading a JSON document of 20,000 records. */
const CALIBRATION_RECORDS = 20_000;

/**
 * How many times {@link calibrate} reads it: about 0.3 CPU-s on a development machine, many of the
 * 16 ms steps Windows counts CPU time in.
 */
const CALIBRATION_ROUNDS = 40;

/**
 * How fast this run's runner is (#677): the CPU seconds Webforge's main process takes to read and
 * write a JSON document {@link CALIBRATION_RECORDS} records long, {@link CALIBRATION_ROUNDS} times
 * over, the quickest of three tries, so one stall doesn't make the runner look slow. Done once a
 * worker, when its first opening is checked, after that opening is measured; and again, with
 * `fresh`, for each opening that misses its CPU budget (#1466), which is judged against both.
 *
 * Only the thread doing it is timed: the process's other threads may still be saving the new site
 * (the storage writer, libuv's pool), and counting their work would make the runner look slow, so
 * work an opening leaves behind would loosen the budget meant to catch it.
 */
async function calibrate(app: ElectronApplication): Promise<number> {
  const tries = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    tries.push(
      await app.evaluate(
        (_electron, { records, rounds }) => {
          const text = JSON.stringify(
            Array.from({ length: records }, (_, n) => ({
              id: n,
              name: `Record ${n}`,
              tags: ["a"],
            })),
          );
          const start = process.threadCpuUsage();
          for (let round = 0; round < rounds; round++) JSON.stringify(JSON.parse(text));
          const used = process.threadCpuUsage(start);
          return (used.user + used.system) / 1e6;
        },
        { records: CALIBRATION_RECORDS, rounds: CALIBRATION_ROUNDS },
      ),
    );
  }
  return Math.min(...tries);
}

/** This worker's calibration, once measured. */
let calibration: Promise<number> | undefined;

/**
 * How much slower than CI's usual runners this runner is, between 1 and {@link MAX_RUNNER_FACTOR}:
 * on CI only, as a local run has its own factor.
 */
async function runnerFactor(
  app: ElectronApplication,
  fresh = false,
): Promise<{ factor: number; seconds: number }> {
  // Measured again if it failed, so one closed app doesn't fail every later budget.
  calibration ??= calibrate(app).catch((error: unknown) => {
    calibration = undefined;
    throw error;
  });
  // A fresh one for this budget alone (#1466): the worker's stays for its later openings.
  const seconds = fresh ? await calibrate(app) : await calibration;
  const usual = CI_CALIBRATION_SECONDS[process.platform];
  if (process.env.CI !== "true" || usual === undefined) return { factor: 1, seconds };
  return { factor: Math.min(MAX_RUNNER_FACTOR, Math.max(1, seconds / usual)), seconds };
}

/**
 * How much more CPU a local run may use than CI's: a development machine draws the canvas on a
 * larger, high-DPI screen and shares its CPU with other work, and opening a site cost it 2–3 times
 * as much (5.3–7.8 CPU-s on Windows). `WEBFORGE_E2E_CPU_SCALE` sets another factor.
 */
const LOCAL_CPU_SCALE = 3;

/** The local factor this run uses: `WEBFORGE_E2E_CPU_SCALE` when set (an empty one is unset). */
function localCpuScale(): number {
  const set = process.env.WEBFORGE_E2E_CPU_SCALE;
  const scale = set === undefined || set.trim() === "" ? LOCAL_CPU_SCALE : Number(set);
  if (!(scale > 0))
    throw new Error(`WEBFORGE_E2E_CPU_SCALE must be a positive number, not "${set}"`);
  return scale;
}

/**
 * The most the median of one spec's openings may take on CI (#569). Windows' backstop catches a
 * hang only, as its runners stall now and then (#561); the median of the six templates' openings,
 * which one stall doesn't move, catches a wait added to every opening there too. 6 s, twice the
 * product's 3 s, as Linux's and macOS's backstops: Windows' usual median was 1.36 s, and its
 * slowest 3.85 s, on a runner whose every opening was slow (69 jobs, 26–28 Oct 2026).
 */
const CI_OPEN_MEDIAN_MS = 6_000;

/**
 * The most the preview's stylesheet swap may take, from its event reaching the page to the new
 * rules applying (spec/04 Phase 3 exit, #622): the product's 100 ms on CI's runners, checked on
 * the median of several swaps. Locally it scales as the CPU budgets do, by the local factor.
 */
const CI_HOT_SWAP_MS = 100;

/** The stylesheet swap's budget in this run: CI's, or CI's times the local factor. */
export function hotSwapBudgetMs(): number {
  return timeForRun(CI_HOT_SWAP_MS);
}

/**
 * A time limit for this run: `ciMs` on CI, and on a local run that times the local factor, as the
 * CPU budgets are. For a test's or a wait's limit, where the work is the same and only the machine
 * differs: a development machine running other worktrees' checks ran dialog-fit's rounds
 * 4–10 times slower than CI, where the slowest round takes about two thirds of its limit (#1690).
 * A run that slows the app has as many times longer (#3037).
 */
export function timeForRun(ciMs: number): number {
  const own = ciMs * cpuSlowdown();
  return process.env.CI === "true" ? own : own * localCpuScale();
}

/** The median opening's budget in this run: CI's, or locally the local backstop. */
export function openMedianBudgetMs(): number {
  return process.env.CI === "true"
    ? CI_OPEN_MEDIAN_MS
    : Math.max(LOCAL_OPEN_WALL_BACKSTOP_MS, CI_OPEN_MEDIAN_MS);
}

/** A CPU budget and a wall-clock backstop, and where the CPU budget comes from. */
export type Budget = {
  readonly cpuSeconds: number;
  readonly wallMs: number;
  /** Which budget it is, for a miss to say: CI's, or the local one. */
  readonly source: string;
};

/**
 * Opening a site's budget in this run: CI's CPU time for its platform, grown on a slow runner
 * ({@link runnerFactor}) or scaled when local, and the wall-clock backstop. Worked out when a test
 * checks it, so a spec that never does (spellcheck) loads whatever the platform or settings.
 */
export async function openBudget(
  app: ElectronApplication,
  options: {
    /**
     * From a calibration measured now, not the worker's (#1466): for an opening that missed its
     * budget, judged again against the runner as it is. The worker's calibration stays as it was.
     */
    readonly fresh?: boolean;
  } = {},
): Promise<Budget> {
  const ci = CI_OPEN_CPU_SECONDS[process.platform];
  const wallMs = CI_OPEN_WALL_BACKSTOP_MS[process.platform];
  if (ci === undefined || wallMs === undefined) {
    throw new Error(`No budget for opening a site on ${process.platform}`);
  }
  const { factor, seconds } = await runnerFactor(app, options.fresh === true);
  const calibrated = `calibration ${seconds.toFixed(3)} CPU-s`;
  if (process.env.CI === "true") {
    return {
      cpuSeconds: Math.round(ci * factor * 100) / 100,
      wallMs,
      source: `CI's on ${process.platform} × ${factor.toFixed(2)}, ${calibrated}`,
    };
  }
  const scale = localCpuScale();
  return {
    cpuSeconds: Math.round(ci * scale * 100) / 100,
    wallMs: Math.max(LOCAL_OPEN_WALL_BACKSTOP_MS, wallMs),
    source: `local on ${process.platform}, CI's × ${scale}, ${calibrated}`,
  };
}

/** One of Webforge's processes: its id with its start, as a pid can be used again. */
type ProcessKey = string;

/** A process's CPU seconds so far, and its kind. */
type ProcessCpu = { readonly type: string; readonly cpu: number };

/** CPU seconds each of Webforge's processes has used so far, by process (pid and start time). */
async function cpuSoFar(app: ElectronApplication): Promise<Map<ProcessKey, ProcessCpu>> {
  const metrics = await app.evaluate(({ app: electronApp }) =>
    electronApp.getAppMetrics().map((metric) => ({
      key: `${metric.pid}@${metric.creationTime}`,
      // A utility process by its name, such as "Webforge canvas styles" (#945).
      type: metric.name === undefined ? metric.type : `${metric.type} (${metric.name})`,
      cpu: metric.cpu.cumulativeCPUUsage,
    })),
  );
  const missing = metrics.filter((metric) => metric.cpu === undefined);
  if (missing.length > 0) {
    // Optional in Electron's types: a platform without it can't check the work, and says so.
    throw new Error(
      `Electron gives no cumulativeCPUUsage for ${missing.map((metric) => metric.type).join(", ")} on ${process.platform}: the CPU budget can't be checked (ADR 0014)`,
    );
  }
  return new Map(
    metrics.map((metric) => [metric.key, { type: metric.type, cpu: metric.cpu ?? 0 }]),
  );
}

/**
 * What an operation cost: its wall-clock time, the CPU time Webforge spent on it, and the kinds of
 * the processes that exited meanwhile, whose time is lost.
 */
export type Work = {
  readonly wallMs: number;
  readonly cpuSeconds: number;
  readonly exited: readonly string[];
  /** The CPU seconds by kind of process, costliest first, for a miss to say where it went. */
  readonly byProcess: readonly (readonly [string, number])[];
};

/**
 * Starts measuring an operation; the returned function ends it. The CPU time is every process's
 * use between the two: one that started meanwhile (the export worker), or reused an old one's pid,
 * from 0. One that exits meanwhile is lost, so the count can only come out low; it is named in
 * the result. Creating a site keeps its window's renderer (`exited` stays empty), so its work
 * counts in full.
 */
export async function measureWork(app: ElectronApplication): Promise<() => Promise<Work>> {
  const before = await cpuSoFar(app);
  const started = Date.now();
  return async () => {
    const wallMs = Date.now() - started;
    const after = await cpuSoFar(app);
    let cpuSeconds = 0;
    const byType = new Map<string, number>();
    for (const [key, { type, cpu }] of after) {
      const used = cpu - (before.get(key)?.cpu ?? 0);
      cpuSeconds += used;
      byType.set(type, (byType.get(type) ?? 0) + used);
    }
    const exited = [...before].filter(([key]) => !after.has(key)).map(([, { type }]) => type);
    const byProcess = [...byType].toSorted(([, a], [, b]) => b - a);
    return { wallMs, cpuSeconds, exited, byProcess };
  };
}

/** What {@link checkWork} found: the line to log, and why the work failed its budget, if it did. */
export type WorkVerdict = { readonly line: string; readonly failure?: string };

/** `budget`'s CPU part as a line shows it: its seconds and where they come from. */
const cpuOf = (budget: Budget) => `${budget.cpuSeconds} (${budget.source})`;

/**
 * Judges an operation's work against its budget (#1466): its CPU time, then its wall-clock
 * backstop. Over its CPU budget, and with `recalibrate`, it asks for the budget again from a
 * calibration measured now, and judges the same cost against that, where it differs: a runner that slowed down after
 * its first calibration gets the budget a slow runner gets, up to `MAX_RUNNER_FACTOR`. Both budgets
 * and both verdicts go in the line, and a miss against the second fails, so a real regression,
 * which costs more at either calibration, can't hide behind a slower second one.
 */
export async function checkWork(
  work: Work,
  budget: Budget,
  what: string,
  recalibrate?: () => Promise<Budget>,
): Promise<WorkVerdict> {
  const cpu = work.cpuSeconds.toFixed(2);
  const lost =
    work.exited.length === 0 ? "" : `; exited meanwhile, not counted: ${work.exited.join(", ")}`;
  const by = work.byProcess.map(([type, used]) => `${type} ${used.toFixed(2)}`).join(", ");
  const over = work.cpuSeconds > budget.cpuSeconds;
  const second = over && recalibrate !== undefined ? await recalibrate() : undefined;
  // A budget that doesn't follow the calibration (off CI) comes out the same: no second verdict.
  const again = second?.cpuSeconds === budget.cpuSeconds ? undefined : second;
  const judged =
    again === undefined
      ? `${cpu} CPU-s of ${cpuOf(budget)}`
      : `${cpu} CPU-s of ${cpuOf(budget)}: over; again: of ${cpuOf(again)}: ${work.cpuSeconds > again.cpuSeconds ? "over" : "within"}`;
  const line = `${what}: ${judged} (${by}), ${work.wallMs} ms of ${budget.wallMs}${lost}`;
  const cpuFailure =
    !over || (again !== undefined && work.cpuSeconds <= again.cpuSeconds)
      ? undefined
      : again === undefined
        ? `${what} cost ${cpu} CPU-s, over its ${cpuOf(budget)}`
        : `${what} cost ${cpu} CPU-s, over its ${cpuOf(budget)}, and over ${cpuOf(again)} calibrated again`;
  const failure =
    cpuFailure ??
    (work.wallMs > budget.wallMs
      ? `${what} took ${work.wallMs} ms, over its ${budget.wallMs} ms backstop`
      : undefined);
  return failure === undefined ? { line } : { line, failure };
}

/**
 * Checks an operation's work against its CPU budget and its wall-clock backstop ({@link checkWork},
 * calibrating again on a CPU miss with `recalibrate`), and prints the line (in the report and the
 * log), so CI's runs show what each costs.
 */
export async function expectWorkWithin(
  work: Work,
  budget: Budget,
  what: string,
  recalibrate?: () => Promise<Budget>,
): Promise<void> {
  const { line, failure } = await checkWork(work, budget, what, recalibrate);
  test.info().annotations.push({ type: "work", description: line });
  console.log(`[work] ${line}`);
  if (failure !== undefined) failBudget(failure);
}

/** The median of `values`; with none, infinity, which {@link holdToBudget} refuses. */
export function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? Number.POSITIVE_INFINITY;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2;
}

/**
 * The fewest openings a median is checked over. A failed test starts a fresh worker, whose
 * `afterAll` sees only the openings after it: one stall among two or three would move their median
 * and fail the run a second time, for nothing new.
 */
const MEDIAN_OPENINGS = 4;

/**
 * Checks the median of `wallMs`, the wall-clock times of one spec's openings, against `budgetMs`
 * (#569), and prints it in the log beside each opening's. Fewer than {@link MEDIAN_OPENINGS} are
 * only printed.
 */
export function expectMedianWithin(
  wallMs: readonly number[],
  budgetMs: number,
  what: string,
): void {
  if (wallMs.length < MEDIAN_OPENINGS) {
    console.log(`[work] ${what}: ${wallMs.length} openings, too few for a median, not checked`);
    return;
  }
  const medianMs = Math.round(median(wallMs));
  console.log(`[work] ${what}: median ${medianMs} ms of ${budgetMs}, of ${wallMs.length}`);
  if (medianMs > budgetMs) {
    failBudget(`${what}: the median took ${medianMs} ms, over its ${budgetMs} ms`);
  }
}

/**
 * `value` to a tenth: a time from `performance.now()` comes with a float's tail, and a box's length
 * is compared and told to a tenth of a pixel (`settled.ts`).
 */
export const tenth = (value: number): number => Math.round(value * 10) / 10;

/**
 * Whether a performance figure over its budget fails its test on `platform` (#2386): on Windows
 * and Linux it does, and on macOS it's reported only. The same commit's timings on macOS' runner
 * varied twofold within half an hour (689, 469 and 357 ms for one click), so a fixed budget there
 * fails on the runner, not the app; Windows is where targets are set and checked.
 */
const budgetGates = (platform: string): boolean => platform !== "darwin";

/** What {@link holdToBudget} makes of a figure. */
export type BudgetVerdict = {
  /** The line printed for every figure. */
  readonly line: string;
  /** For a figure over its budget: its note ({@link reportOverBudget}). */
  readonly over?: string;
  /** Whether a figure over its budget fails the test here. */
  readonly gates: boolean;
  /** What a failure says: the figure's name, and `detail` if given. */
  readonly message: string;
};

/**
 * Judges `measured` against `budget` on `platform` (by default this one's): over it when it's not
 * under. A figure that isn't a finite number of 0 or more is a broken measurement, not a figure,
 * and throws, so it fails on every system.
 */
export function budgetVerdict(
  measured: number,
  budget: number,
  what: string,
  {
    platform = process.platform,
    detail,
  }: { readonly platform?: string; readonly detail?: string | undefined } = {},
): BudgetVerdict {
  if (!Number.isFinite(measured) || measured < 0) {
    throw new Error(`${what}: ${measured} isn't a measurement`);
  }
  const gates = budgetGates(platform);
  // To a tenth, unless that rounds a figure within its budget up to it: then to a hundredth, down.
  const shown =
    measured < budget && tenth(measured) >= budget
      ? Math.floor(measured * 100) / 100
      : tenth(measured);
  const more = detail === undefined ? "" : `\n${detail}`;
  const line = `[budget] ${what}: ${shown}, under ${budget} wanted`;
  const message = `${what}${more}`;
  if (measured < budget) return { line, gates, message };
  const where = gates ? "" : "; reported only on macOS (#2386)";
  return {
    line,
    gates,
    message,
    over: `${what}: ${shown}, over its budget of under ${budget}${where}${more}`,
  };
}

/** A note as a GitHub Actions warning, which the run's summary page shows. */
export function overBudgetWarning(description: string, label = "Over budget"): string {
  return workflowCommand("warning", label, description);
}

/**
 * Notes a figure over its budget, for a figure reported rather than failed, or before it fails:
 * - in the test's report, as an `over budget` annotation;
 * - in the job's log, as `Over budget: …`, since the list reporter doesn't show annotations;
 * - on GitHub Actions, as a warning on the run's summary page, and as a line of the job's summary,
 *   so a miss that fails nothing (on macOS, #2386) is seen without reading the log.
 *
 * `label` is for a figure noted before its budget is met, which isn't over it.
 */
export function reportOverBudget(description: string, label = "Over budget"): void {
  test.info().annotations.push({ type: label.toLowerCase(), description });
  console.log(`${label}: ${description}`);
  if (process.env.GITHUB_ACTIONS !== "true") return;
  // A retry's miss says so, so it can be told from the first try's.
  const { retry } = test.info();
  const tried = retry > 0 ? ` (retry ${retry})` : "";
  console.log(overBudgetWarning(`${description}${tried}`, label));
  const [first] = description.split("\n");
  appendStepSummary(`- ${label} (${process.platform}${tried}): ${first}`);
}

/**
 * Notes a build's `size` (a line that says its `bytes`) that is near its `limit`, `from` a size a
 * little under it: a second chance before the limit is met. `detail` says what it's made of.
 */
export function noteNearLimit(build: {
  readonly size: string;
  readonly bytes: number;
  readonly from: number;
  readonly limit: number;
  readonly detail: string;
}): void {
  const { size, bytes, from, limit, detail } = build;
  if (bytes < from || bytes > limit) return;
  reportOverBudget(
    `${size}, under its limit of ${limit}, which the Monday look back sets again\n${detail}`,
    "Near its limit",
  );
}

/**
 * Holds a performance figure to its budget: `measured` must be under `budget`. `what` names it,
 * with its unit ("undo p95 (ms)"), and `detail`, if given, says more about a miss (each opening's
 * steps). The figure is always printed, on one line, and one over its budget is reported
 * ({@link reportOverBudget}). Where the budget gates ({@link budgetVerdict}), it fails the
 * test softly too, at its end, so every figure after it is still measured and recorded; on macOS
 * it doesn't fail. A check of what the app did (a page loaded, an Undo undid) is a plain `expect`,
 * which fails everywhere. A figure reported only, on every system (the first cold start on a new
 * profile, the commit's end to end, the first unasked change's), goes to {@link reportOverBudget} instead.
 */
export function holdToBudget(
  measured: number,
  budget: number,
  what: string,
  detail?: string,
): void {
  const verdict = budgetVerdict(measured, budget, what, { detail });
  console.log(verdict.line);
  if (verdict.over !== undefined) reportOverBudget(verdict.over);
  if (verdict.gates) expect.soft(measured, verdict.message).toBeLessThan(budget);
}
