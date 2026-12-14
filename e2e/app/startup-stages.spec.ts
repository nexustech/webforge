import { EventEmitter } from "node:events";
import { type ElectronApplication, errors, expect, type Page, test } from "@playwright/test";
import {
  createAppTracker,
  launchDesktopApp,
  launchTiming,
  sayingHowFarItGot,
  startupStages,
} from "./launch.js";

// A launch whose window never comes says how far the app's start-up got (#2204): on macOS CI a
// relaunch once sat 30 s without a window, alive, with nothing to say where it stopped.

type Launched = Pick<ElectronApplication, "firstWindow" | "evaluate">;

/** An app whose window never comes, its main answering `marks` (or never, if `undefined`). */
function stuck(marks: readonly string[] | undefined): Launched {
  return {
    firstWindow: () =>
      Promise.reject(
        new errors.TimeoutError(
          'electronApplication.firstWindow: Timeout 30000ms exceeded while waiting for event "window"',
        ),
      ),
    evaluate: () =>
      marks === undefined ? new Promise(() => undefined) : Promise.resolve([...marks]),
  } as unknown as Launched;
}

/** The error `app.firstWindow()` fails with. */
async function failure(app: Launched): Promise<Error> {
  try {
    await app.firstWindow();
  } catch (error) {
    return error as Error;
  }
  throw new Error("The window came");
}

test("says the stages main reached, and the last of its output, when no window comes", async () => {
  const app = sayingHowFarItGot(
    stuck(["main-entry at 40 ms", "ready at 812 ms"]),
    // With what a replacement pattern would read as one (`$&`), to be kept as written.
    () => "a line costing $& more\n",
    () => "launched 412 ms after this worker process's previous app ended",
  );

  const error = await failure(app);

  // Still Playwright's timeout, so a test reads it as before.
  expect(error).toBeInstanceOf(errors.TimeoutError);
  expect(error.message).toContain('waiting for event "window"');
  expect(error.message).toContain("Start-up stages reached: main-entry at 40 ms, ready at 812 ms");
  expect(error.message).toContain("main's output, its last part: \na line costing $& more");
  expect(error.message).toContain(
    "This launch: launched 412 ms after this worker process's previous app ended",
  );
  // In the stack too, which is what the reporter prints, above the stack's lines.
  const stack = error.stack ?? "";
  expect(stack).toContain("Start-up stages reached: main-entry at 40 ms, ready at 812 ms");
  expect(stack).toContain("a line costing $& more");
  expect(stack.indexOf("Start-up stages")).toBeLessThan(stack.indexOf("    at "));
});

test("says main didn't answer, maybe blocked, when it doesn't for its stages", async () => {
  const app = sayingHowFarItGot(
    stuck(undefined),
    () => "",
    () => "",
  );

  const start = Date.now();
  const error = await failure(app);

  expect(Date.now() - start).toBeLessThan(10_000);
  expect(error.message).toContain("its event loop may be blocked");
  expect(error.message).toContain("main's output, its last part: (nothing)");
});

test("says how long after the worker's last app a launch began, and what still ran", () => {
  expect(launchTiming({ sincePrevious: undefined, stillRunning: 0, connectedAfter: 1300 })).toBe(
    "launched with no app of this worker process's ended before it; Playwright connected 1300 ms after starting Electron",
  );
  expect(launchTiming({ sincePrevious: 250, stillRunning: 1, connectedAfter: 900 })).toBe(
    "launched 250 ms after this worker process's previous app ended, with 1 of its apps still running; Playwright connected 900 ms after starting Electron",
  );
});

/** A launched app's process that has `exitCode` and `signalCode`, which `end()` exits. */
function fakeChild(exitCode: number | null = null, signalCode: NodeJS.Signals | null = null) {
  const child = Object.assign(new EventEmitter(), { exitCode, signalCode });
  const end = () => child.emit("exit", 0, null);
  return { child, end };
}

test("counts a worker's apps from launch to exit, and when the last one ended", () => {
  let clock = 1_000;
  const apps = createAppTracker(() => clock);
  expect(apps.starting()).toEqual({ started: 1_000, sincePrevious: undefined, stillRunning: 0 });

  const first = fakeChild();
  apps.track(first.child);
  clock = 1_500;
  // One launched while the first still runs.
  expect(apps.starting()).toMatchObject({ sincePrevious: undefined, stillRunning: 1 });
  const second = fakeChild();
  apps.track(second.child);

  clock = 2_000;
  first.end();
  clock = 2_100;
  second.end();
  clock = 2_400;
  expect(apps.starting()).toEqual({ started: 2_400, sincePrevious: 300, stillRunning: 0 });
});

test("counts an app that had already ended, by its code or a signal, as just ended", () => {
  let clock = 1_000;
  const apps = createAppTracker(() => clock);
  apps.track(fakeChild(null, "SIGABRT").child);
  clock = 1_200;
  expect(apps.starting()).toMatchObject({ sincePrevious: 200, stillRunning: 0 });
  apps.track(fakeChild(1).child);
  expect(apps.starting()).toMatchObject({ sincePrevious: 0, stillRunning: 0 });
});

test("leaves a window that comes, and any other failure, as they were", async () => {
  const page = {} as Page;
  const opened = sayingHowFarItGot(
    {
      firstWindow: () => Promise.resolve(page),
      evaluate: () => Promise.resolve([]),
    } as unknown as Launched,
    () => "",
    () => "",
  );
  expect(await opened.firstWindow()).toBe(page);

  const closed = new Error("Target page, context or browser has been closed");
  const ended = sayingHowFarItGot(
    {
      firstWindow: () => Promise.reject(closed),
      evaluate: () => Promise.resolve([]),
    } as unknown as Launched,
    () => "",
    () => "",
  );
  expect(await failure(ended)).toBe(closed);
  expect(closed.message).not.toContain("Start-up stages");
});

test("reads a real app's stages, in order, its window's last", async () => {
  const app = await launchDesktopApp();
  try {
    await app.firstWindow();
    const stages = await startupStages(app);
    const names = stages.split(", ").map((stage) => stage.split(" at ")[0]);
    expect(names[0]).toBe("main-entry");
    // AppKit's finishing of the launch begun, on macOS, before Electron's `ready` (#2204).
    expect(names.indexOf("will-finish-launching")).toBeGreaterThan(0);
    expect(names.indexOf("will-finish-launching")).toBeLessThan(names.indexOf("ready"));
    expect(names).toContain("site-opened");
    expect(names.at(-1)).toBe("window-created");
  } finally {
    await app.close();
  }
});
