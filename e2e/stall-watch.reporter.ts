import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
  TestStep,
} from "@playwright/test/reporter";
import { descendants, killTree, listProcesses } from "./processes.js";

/** How long a run may go with no test starting or ending, between tests (#2043). */
const BETWEEN_TESTS_MS = 5 * 60_000;
/**
 * How long a running test may go with no step and no output, past its own timeout as declared. A
 * test that raises its timeout from inside its body (edit-panel-fit's 10 minutes) still takes a
 * step every few seconds, and only a test that's stuck goes this long without one.
 */
const PAST_TIMEOUT_MS = 3 * 60_000;
/** How long, after ending the stuck workers, before the run is given up on altogether. */
const AFTER_ENDING_MS = 2 * 60_000;
/** How often the watch looks. */
const LOOK_EVERY_MS = 15_000;

/**
 * Ends a CI run's stall (#2043): when nothing has happened (no test starting or ending, no step,
 * no output) for five minutes between tests, or for three minutes past a running test's own
 * timeout. Twice, the Windows export job sat silent until its 26-minute limit as Playwright closed
 * WebKit's worker to start Edge's: a worker that keeps sending its heartbeat while it closes is
 * waited for with no limit.
 *
 * It says where the run stopped and which of the runner's processes were alive, then ends the
 * runner's workers (by their ids, never by name). Playwright then goes on as after any worker that
 * died: the next project starts, the report is written and uploaded, and the run fails, as
 * `onEnd` says. Only if nothing happens for two minutes more does it end the run itself.
 */
// Playwright loads a reporter as its module's default export, as it does a config: biome.json lets
// `*.reporter.ts` have one, beside `*.config.ts` (JSON has no room for the reason there).
export default class StallWatch implements Reporter {
  private lastChange = Date.now();
  private lastEvent = "the run's start";
  private running: TestCase | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** When it last ended the workers, if it has. */
  private endedAt: number | undefined;

  onBegin(_config: FullConfig, _suite: Suite): void {
    this.timer = setInterval(() => void this.look(), LOOK_EVERY_MS);
    this.timer.unref();
  }

  onTestBegin(test: TestCase): void {
    this.note(`started "${nameOf(test)}"`);
    this.running = test;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    this.note(`"${nameOf(test)}" ended, ${result.status}`);
    this.running = undefined;
  }

  onStepBegin(test: TestCase, _result: TestResult, step: TestStep): void {
    this.note(`"${nameOf(test)}" began a step, ${step.title}`);
  }

  onStepEnd(test: TestCase, _result: TestResult, step: TestStep): void {
    this.note(`"${nameOf(test)}" ended a step, ${step.title}`);
  }

  onStdOut(): void {
    this.lastChange = Date.now();
  }

  onStdErr(): void {
    this.lastChange = Date.now();
  }

  async onEnd(): Promise<{ status: FullResult["status"] } | undefined> {
    if (this.timer !== undefined) clearInterval(this.timer);
    return this.endedAt === undefined ? undefined : { status: "failed" };
  }

  private note(event: string): void {
    this.lastChange = Date.now();
    this.lastEvent = event;
  }

  private async look(): Promise<void> {
    const now = Date.now();
    // Ended the workers, and nothing since: give the run a while to go on, then end it.
    if (this.endedAt !== undefined && this.lastChange <= this.endedAt) {
      if (now - this.endedAt < AFTER_ENDING_MS) return;
      console.error(
        "\nStall watch (#2043): still nothing two minutes after ending the workers. The run ends here.\n",
      );
      process.exit(1);
    }
    const quiet = now - this.lastChange;
    const running = this.running;
    const limit =
      running === undefined ? BETWEEN_TESTS_MS : Math.max(running.timeout, 0) + PAST_TIMEOUT_MS;
    if (quiet < limit) return;
    this.endedAt = now;
    const seconds = Math.round(quiet / 1000);
    const listed = await listProcesses();
    const under = descendants(listed, process.pid);
    // Its workers: the node processes right under it (macOS' `ps` names each by its full path).
    const workers = under.filter(
      (each) => each.depth === 0 && /(^|\/)node(\.exe)?$/i.test(each.name),
    );
    console.error(
      [
        "",
        `Stall watch (#2043): nothing has happened for ${Math.floor(seconds / 60)} min ${seconds % 60} s, since ${this.lastEvent}.`,
        running === undefined
          ? "No test is running: Playwright is between tests, stopping a worker or starting the next."
          : `"${nameOf(running)}" is still running, past its own timeout.`,
        under.length === 0
          ? "The runner's processes can't be listed here."
          : [
              "The runner's processes still alive:",
              ...under.map((each) => `  ${"  ".repeat(each.depth)}${each.name} (${each.id})`),
            ].join("\n"),
        `Ending the runner's workers (${workers.map((each) => each.id).join(", ") || "none found"}), so the run goes on and fails.`,
        "",
      ].join("\n"),
    );
    for (const worker of workers) await killTree(worker.id, listed);
  }
}

/** A test as the list reporter names it: its project and its titles. */
function nameOf(test: TestCase): string {
  return test
    .titlePath()
    .filter((part) => part !== "")
    .join(" › ");
}
