import { type ChildProcess, execFile, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import {
  type BrowserContext,
  type ElectronApplication,
  _electron as electron,
  errors,
  expect,
  type Frame,
  type Page,
  type TestInfo,
  test,
} from "@playwright/test";
import { ProjectStore } from "@webforge/storage";
import { addNoMotionSheet, NO_MOTION_SHEET } from "../no-motion.js";
import { CANVAS_FRAME } from "./selectors.js";

/** The desktop app's folder; its production build is in `out/`. */
export const desktopDir = join(import.meta.dirname, "../../apps/desktop");
const desktopPackageJson = join(desktopDir, "package.json");

/** Version of the desktop app, as the main process reports it through `app.getVersion()`. */
export const desktopVersion: string = (
  JSON.parse(readFileSync(desktopPackageJson, "utf8")) as { version: string }
).version;

/** Every script of main's build: its path under `out/main`, and its code. */
export function mainBuildScripts(): { file: string; code: string }[] {
  const root = join(desktopDir, "out/main");
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".js"))
    .map((file) => ({ file, code: readFileSync(join(root, file), "utf8") }));
}

/**
 * Whether process `pid` is still running. A missing id is not: `process.kill(0, 0)` would signal
 * the runner's own process group on POSIX, and say yes.
 */
export function isRunning(pid: number | undefined): boolean {
  if (pid === undefined || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A fresh folder for the app's user data (preferences, credentials), so tests never share one. */
export function newUserDataDir(): string {
  return mkdtempSync(join(tmpdir(), "webforge-e2e-user-"));
}

/**
 * The Electron binary the app depends on, and an environment that runs its production build: for
 * a test that starts the app itself, as cold-start.perf.ts does without Playwright's launcher.
 */
export function electronCommand(): { executablePath: string; env: Record<string, string> } {
  if (!existsSync(join(desktopDir, "out/main/index.js"))) {
    throw new Error("apps/desktop is not built: run `pnpm e2e` from the repository root");
  }
  // The electron package exports the path of its binary (downloaded on first use).
  const executablePath = String(createRequire(desktopPackageJson)("electron"));
  // Never point the app at a dev server, even if one is set in the shell.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== "ELECTRON_RENDERER_URL",
    ),
  );
  // The switches main reads only in an unpackaged app, each named in main's e2e-hooks.ts (#1972):
  // main's AI bridge on its globals, for ai-commands.spec.ts; a line on stderr once it has closed
  // (#534); Download and bundle's network stood in for, so no test reaches another website (3.9);
  // the fonts' downloads from Fontsource stood in for too; and the phone preview on 127.0.0.1
  // (#748). The rule: no E2E test listens on an address beyond this computer, or Windows Firewall
  // asks about each worktree's Electron.
  return {
    executablePath,
    env: {
      ...env,
      WEBFORGE_E2E_AI: "1",
      WEBFORGE_E2E_CLOSED: "1",
      WEBFORGE_E2E_BUNDLE: "1",
      WEBFORGE_E2E_FONTS: "1",
      WEBFORGE_E2E_PHONE: "1",
      // Each step of an opening timed in main, for a missed budget to name its steps (#1560).
      WEBFORGE_STEP_TIMINGS: "1",
    },
  };
}

/** An appearance a test launches the app in, as Settings' Appearance saves it. */
export type TestTheme = "dark" | "light" | "system";

/**
 * Gives `userData` the preferences a test starts with: the first-time tips (5.4a) shown only with
 * `tips`, in `theme`. Only where there are no preferences yet: a test that restarts the app keeps
 * its own.
 */
export function writeTestPreferences(
  userData: string,
  tips = false,
  theme: TestTheme = "dark",
): void {
  const preferences = join(userData, "preferences.json");
  if (existsSync(preferences)) return;
  mkdirSync(userData, { recursive: true });
  writeFileSync(
    preferences,
    // Dark by default, as the editor was before it followed the computer (#1169): the same on
    // every runner.
    JSON.stringify({ theme, onboarding: { tour: "new", tipsSeen: [], showTips: tips } }),
  );
}

/**
 * Starts Webforge again while it runs, with the same user data, as a double-click on a `.wforge`
 * does (1.8). The new launch hands its command line to the running app and exits; this resolves
 * with its exit code.
 */
export async function launchSecondInstance(options: {
  readonly args: readonly string[];
  readonly userDataDir: string;
}): Promise<number | null> {
  const { executablePath, env } = electronCommand();
  const child = spawn(
    executablePath,
    [desktopDir, `--user-data-dir=${options.userDataDir}`, ...options.args],
    { cwd: desktopDir, env, stdio: "ignore" },
  );
  // Counted, so a launch just after a hand-over says so (#2204).
  workerApps.track(child);
  return exitCodeWithin(child, HAND_OVER_TIMEOUT_MS);
}

/**
 * How long a second launch may take to hand its command line to the running app and exit (#1161).
 * It takes about a second; one that hasn't exited by then is stuck.
 */
const HAND_OVER_TIMEOUT_MS = 30_000;

/**
 * `child`'s exit code once it exits, within `timeoutMs`. One that hasn't is ended as a close ends
 * an app (told to, then killed outright `killTimeoutMs` later), and the wait fails, so the test
 * fails at once: a wait for its exit with no limit held a CI job until GitHub cancelled it, with
 * no report of which test it was (#1161).
 */
export async function exitCodeWithin(
  child: ChildProcess,
  timeoutMs: number,
  killTimeoutMs = KILL_TIMEOUT_MS,
): Promise<number | null> {
  if (child.exitCode !== null || child.signalCode !== null) return child.exitCode;
  const exited = once(child, "exit").then(([code]) => code as number | null);
  const timers: ReturnType<typeof setTimeout>[] = [];
  /** Resolves with "late" after `ms`. */
  const after = (ms: number) =>
    new Promise<"late">((resolve) => {
      timers.push(setTimeout(() => resolve("late"), ms));
    });
  try {
    const code = await Promise.race([exited, after(timeoutMs)]);
    if (code !== "late") return code;
    if (
      (await Promise.race([endProcess(child).then(() => exited), after(killTimeoutMs)])) === "late"
    ) {
      await Promise.race([endProcess(child, true).then(() => exited), after(killTimeoutMs)]);
    }
  } finally {
    for (const timer of timers) clearTimeout(timer);
  }
  throw new Error(`The process didn't exit within ${timeoutMs} ms, so it was ended (#1161)`);
}

/**
 * The most the app's start may add to a test's timeout, in all (#1582): a start that hangs still
 * fails within a bounded time, at its own wait and with its own message (Electron's launch gives up
 * after 30 s, the canvas's waits after {@link CANVAS_START_TIMEOUT_MS}).
 */
const START_ALLOWANCE_MS = 60_000;

/** How much of {@link START_ALLOWANCE_MS} each test has used. */
const startTimeAdded = new WeakMap<TestInfo, number>();

/** The test running, or its hook; undefined outside a test. */
function runningTest(): TestInfo | undefined {
  try {
    return test.info();
  } catch {
    return undefined;
  }
}

/**
 * Runs `work`, a step of the app's start, without its time counting against the running test's
 * timeout (#1582): a launch on a slow runner took 19 s of a test's 60, and the test ran out of
 * time while the site was still exporting. The timeout grows by what the step took, up to
 * {@link START_ALLOWANCE_MS} in all for the test, so its own steps keep their full time. Outside
 * a test, or in one without a timeout, it only runs `work`.
 */
async function notCountedAgainstTest<T>(work: () => Promise<T>): Promise<T> {
  const info = runningTest();
  if (info === undefined || info.timeout === 0) return work();
  const used = startTimeAdded.get(info) ?? 0;
  const room = START_ALLOWANCE_MS - used;
  if (room <= 0) return work();
  const timeout = info.timeout;
  // All the room first, so the step fails at its own wait rather than at the test's timeout.
  info.setTimeout(timeout + room);
  const started = performance.now();
  try {
    return await work();
  } finally {
    const took = Math.min(room, Math.ceil(performance.now() - started));
    startTimeAdded.set(info, used + took);
    info.setTimeout(timeout + took);
  }
}

/**
 * Launches the built desktop app (`apps/desktop/out`) with the Electron version the app depends on.
 * The app runs as it does in production: it loads the renderer from webforge-app://, not a dev
 * server.
 * Its user data goes to `userDataDir`, never the tester's own. Without one, it gets a new
 * temporary folder that is deleted when the app closes; a test that restarts the app passes its
 * own folder (from {@link newUserDataDir}) and deletes it.
 *
 * Without a `.wforge` in `args`, the app opens a new, empty site file (in its own temporary
 * folder), as if the user had just created one, so it starts in the editor with the starter site.
 * `site: false` starts it without one, on the start screen (1.8).
 *
 * The time it takes doesn't count against the running test's timeout (#1582).
 */
export function launchDesktopApp(options: LaunchOptions = {}): Promise<WebforgeApp> {
  return notCountedAgainstTest(() => launch(options));
}

/** What {@link launchDesktopApp} takes. */
type LaunchOptions = {
  /** Extra command-line arguments, e.g. a `.wforge` path as a double-click passes it. */
  readonly args?: readonly string[];
  /** Where the app keeps its user data; a new temporary folder by default. */
  readonly userDataDir?: string;
  /** Whether to open a new, empty site when `args` name none; true by default. */
  readonly site?: boolean;
  /**
   * Whether the first-time tips show (5.4a). Off by default, as for someone who has seen them,
   * so a tip never covers what a test clicks next; onboarding.spec.ts turns them on.
   */
  readonly tips?: boolean;
  /**
   * The appearance it starts in: Dark by default. The editor reads it as it starts, so a test of
   * Light launches in it, then waits for `html[data-theme]`.
   */
  readonly theme?: TestTheme;
  /** More of the app's environment: `WEBFORGE_E2E_NETLIFY_API`, the mock Netlify's (#70). */
  readonly env?: Readonly<Record<string, string>>;
  /**
   * Whether its windows move as people see them. Off by default (#1493): reduced motion, and every
   * transition and animation over at once (`e2e/no-motion.ts`), so a test never reads the screen
   * mid-change. A test about motion itself, or a timing, turns it on, here or with
   * {@link MOTION_TAG} when a shared hook launches the app.
   */
  readonly motion?: boolean;
  /**
   * For `launch-failures.spec.ts` and the fixture's own check of a relaunch (#1979) only: run once
   * the launch's folders are made, before Electron starts, given those folders, as a step there
   * that throws would be (#2292).
   */
  readonly beforeStart?: (folders: readonly string[]) => void;
  /**
   * Run once the app has started and settled, before it's returned and before its window's canvas
   * is waited for, given the app: for a spec that changes the main process before anything waits on
   * its window, which has started loading by then (`fonts.spec.ts`' stand-in for Fontsource); for
   * a spec that does something in the window before the canvas is waited for (`menu-bar-keys.spec.ts`
   * shows Undo History first); and for `launch-failures.spec.ts`, as a step there that throws would
   * be (#2292).
   */
  readonly afterStart?: (app: ElectronApplication) => Promise<void>;
};

/** A launched app's process, as far as counting it goes. */
type AppProcess = Pick<ChildProcess, "exitCode" | "signalCode"> & {
  once(event: "exit", listener: () => void): unknown;
};

/** How things stood as a launch began (#2204), for {@link launchTiming}. */
type LaunchStart = {
  /** When it began, in ms since the epoch. */
  readonly started: number;
  /** How long after the previous app ended, in ms: `undefined` if none has ended yet. */
  readonly sincePrevious: number | undefined;
  /** How many apps were still running. */
  readonly stillRunning: number;
};

/**
 * The apps one test worker's process launches (#2204): when the last one ended, and how many still
 * run, as {@link launchTiming} says them. A worker that restarts after a failed test starts again
 * with none.
 */
export function createAppTracker(now: () => number) {
  let lastEnded: number | undefined;
  let running = 0;
  return {
    /** How things stand as a launch begins. */
    starting(): LaunchStart {
      const started = now();
      return {
        started,
        sincePrevious: lastEnded === undefined ? undefined : started - lastEnded,
        stillRunning: running,
      };
    },
    /** Counts `child` as running until it exits; one that already has counts as just ended. */
    track(child: AppProcess): void {
      if (child.exitCode !== null || child.signalCode !== null) {
        lastEnded = now();
        return;
      }
      running += 1;
      child.once("exit", () => {
        running -= 1;
        lastEnded = now();
      });
    },
  };
}

/** This worker process's apps. */
const workerApps = createAppTracker(Date.now);

/**
 * How a launch went before its window was waited for (#2204), as {@link createAppTracker} found
 * things when it began: how long after the worker process's previous app ended (`sincePrevious`),
 * how many of its apps still ran (`stillRunning`), and how long Playwright took to connect
 * (`connectedAfter`, from starting Electron, not from the folders and site made before it).
 */
export function launchTiming({
  sincePrevious,
  stillRunning,
  connectedAfter,
}: Omit<LaunchStart, "started"> & { readonly connectedAfter: number }): string {
  const after =
    sincePrevious === undefined
      ? "with no app of this worker process's ended before it"
      : `${sincePrevious} ms after this worker process's previous app ended`;
  const others = stillRunning === 0 ? "" : `, with ${stillRunning} of its apps still running`;
  const connected = `Playwright connected ${connectedAfter} ms after starting Electron`;
  return `launched ${after}${others}; ${connected}`;
}

/** Launches the app, as {@link launchDesktopApp} says. */
async function launch(options: LaunchOptions): Promise<WebforgeApp> {
  const { executablePath, env } = electronCommand();
  // The folders made for this launch, each added as it's made, so one that throws before Electron
  // has started removes those made before it (#2292).
  const temporary: string[] = [];
  // How things stood as this launch began (#2204).
  const start = workerApps.starting();
  const { app, connectedAfter } = await removedIfItThrows(temporary, async () => {
    const userData = options.userDataDir ?? newUserDataDir();
    if (options.userDataDir === undefined) temporary.push(userData);
    writeTestPreferences(userData, options.tips === true, options.theme);
    const args = [...(options.args ?? [])];
    if (options.site !== false && !args.some((arg) => arg.toLowerCase().endsWith(".wforge"))) {
      const siteDir = mkdtempSync(join(tmpdir(), "webforge-e2e-site-"));
      temporary.push(siteDir);
      const sitePath = join(siteDir, "My site.wforge");
      ProjectStore.create(sitePath, { name: "My site" }).close();
      args.push(sitePath);
    }
    options.beforeStart?.(temporary);
    // Timed from here, apart from the folders and the site made above (#2204).
    const launching = Date.now();
    const launched = await electron.launch({
      executablePath,
      args: [desktopDir, `--user-data-dir=${userData}`, ...args],
      cwd: desktopDir,
      env: { ...env, ...options.env },
    });
    return { app: launched, connectedAfter: Date.now() - launching };
  });
  if (temporary.length > 0) {
    app.on("close", () => {
      for (const folder of temporary) void removeWhenFree(folder);
    });
  }
  // The bounded close first, so a step after the launch that throws can close it (#2292).
  const closing = closingWithin(app);
  return closedIfItThrows(closing, async () => {
    let child: ChildProcess | undefined;
    try {
      child = app.process();
    } catch {
      // Playwright's app has no process once it has closed by itself, as in closingWithin.
    }
    if (child !== undefined) workerApps.track(child);
    const output = child === undefined ? () => "" : outputTail(child);
    mainOutputs.set(app.context(), output);
    sayingHowFarItGot(app, output, () => launchTiming({ ...start, connectedAfter }));
    if (!(options.motion ?? taggedForMotion())) await stillWindows(app);
    await options.afterStart?.(app);
  });
}

/**
 * `launching`'s result, or, if it throws, the removal of `folders` (those in it by then) started
 * before its error goes on: a launch that never started has no close to remove them (#2292).
 */
export async function removedIfItThrows<T>(
  folders: readonly string[],
  launching: () => Promise<T>,
): Promise<T> {
  try {
    return await launching();
  } catch (error) {
    // Read now, not when called: `folders` grows as `launching` makes them.
    for (const folder of folders) void removeWhenFree(folder);
    throw error;
  }
}

/**
 * `app` once `steps` have run, or, if one throws, `app` closed and the step's own error thrown on:
 * an app started and never returned would run on past its test, holding its folders (#2292). A
 * close that fails is said in the log, never in the step's error's place. Its close is `app`'s own,
 * so its time limit is the caller's to give: `launch()` gives it {@link closingWithin}'s.
 */
export async function closedIfItThrows<App extends { close(): Promise<void> }>(
  app: App,
  steps: () => Promise<void>,
): Promise<App> {
  try {
    await steps();
    return app;
  } catch (error) {
    await app.close().catch((failed: unknown) => {
      const said = failed instanceof Error ? failed.message.split("\n")[0] : String(failed);
      console.log(`[launch] the app wasn't closed after its start failed: ${said}`);
    });
    throw error;
  }
}

/** The prefix of main's start-up marks (`markStartup` in main's startup-timing.ts). */
const STARTUP_MARK = "webforge:";

/** How long main has to answer for its start-up marks before it's taken as maybe blocked. */
const STAGES_TIMEOUT_MS = 3_000;

/** How much of main's output a launch keeps, its last characters, to say what it last wrote. */
const OUTPUT_TAIL = 4_000;

/**
 * What `child` has written to stdout and stderr since the launch returned (what it wrote before
 * that isn't kept), its last {@link OUTPUT_TAIL} characters: main's `console.info` goes to stdout,
 * its errors to stderr. Each stream is decoded as a whole, so a character split between chunks
 * reads as one.
 */
function outputTail(child: ChildProcess): () => string {
  let tail = "";
  for (const stream of [child.stdout, child.stderr]) {
    const decoder = new StringDecoder("utf8");
    stream?.on("data", (data: Buffer) => {
      tail = `${tail}${decoder.write(data)}`.slice(-OUTPUT_TAIL);
    });
  }
  return () => tail;
}

/**
 * The start-up stages main has reached (`markStartup`: main-entry, will-finish-launching, ready,
 * ipc-registered, site-opened, window-created), each with its time since the process started, in
 * order. If main doesn't answer within {@link STAGES_TIMEOUT_MS}, that's said instead (#2204): its
 * event loop may be blocked, or a loaded runner only slow to answer.
 */
export async function startupStages(app: Pick<ElectronApplication, "evaluate">): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const blocked = new Promise<string>((resolve) => {
    timer = setTimeout(
      () =>
        resolve(
          `main didn't answer within ${STAGES_TIMEOUT_MS} ms (its event loop may be blocked)`,
        ),
      STAGES_TIMEOUT_MS,
    );
  });
  const marks = app
    .evaluate(
      (_electron, prefix) =>
        performance
          .getEntriesByType("mark")
          .filter((mark) => mark.name.startsWith(prefix))
          .map((mark) => `${mark.name.slice(prefix.length)} at ${Math.round(mark.startTime)} ms`),
      STARTUP_MARK,
    )
    .then(
      (reached) => (reached.length === 0 ? "no stage marked yet" : reached.join(", ")),
      (error: unknown) => `main couldn't be asked: ${String(error)}`,
    );
  try {
    return await Promise.race([marks, blocked]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `error` with `said` added to its message and stack, so a CI log shows it, and `said` attached to
 * the running test as `name`.
 */
async function sayingInError(error: Error, name: string, said: string): Promise<Error> {
  // Never in the way of the error: an attach can fail once the test has timed out.
  await runningTest()
    ?.attach(name, { body: said, contentType: "text/plain" })
    .catch(() => undefined);
  // The stack too: Playwright's reporter prints the message as the stack has it.
  const before = error.message;
  error.message = `${before}\n${said}`;
  // A function, so a `$&` or `$'` in main's output is taken as text, not a pattern.
  const after = error.message;
  if (error.stack?.includes(before)) error.stack = error.stack.replace(before, () => after);
  return error;
}

/** What main has written, by its window's context, for {@link waitForCanvas} (#2595). */
const mainOutputs = new WeakMap<BrowserContext, () => string>();

/**
 * Makes `app`'s `firstWindow` say how far the app's start-up got when no window comes in time
 * (#2204): main's start-up stages ({@link startupStages}), how the launch went (`timing`, as
 * {@link launchTiming} says it) and the last of what main wrote (`output`), added to the error,
 * so a CI log shows them, and attached to the running test. A relaunch on macOS CI once sat 30 s
 * without a window, alive, with nothing to say where.
 */
export function sayingHowFarItGot<
  App extends Pick<ElectronApplication, "firstWindow" | "evaluate">,
>(app: App, output: () => string, timing: () => string): App {
  const firstWindow = app.firstWindow.bind(app);
  app.firstWindow = async (options) => {
    try {
      return await firstWindow(options);
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
      const stages = await startupStages(app);
      const written = output().trim();
      const said = [
        `Start-up stages reached: ${stages}`,
        `This launch: ${timing()}`,
        `main's output, its last part: ${written === "" ? "(nothing)" : `\n${written}`}`,
      ].join("\n");
      throw await sayingInError(error, "start-up", said);
    }
  };
  return app;
}

/**
 * The tag of a test that runs with motion as people see it, when a shared hook launches the app
 * (#1493): `test("…", { tag: MOTION_TAG }, …)`, with a comment saying why.
 */
export const MOTION_TAG = "@motion";

/** Whether the test running has {@link MOTION_TAG}; false outside a test. */
function taggedForMotion(): boolean {
  return runningTest()?.tags.includes(MOTION_TAG) ?? false;
}

/**
 * Every window of `app`, and each frame in it, asks for reduced motion and has the no-motion sheet
 * (#1493): from the test's side, so the app carries no test-only code. The sheet is added to each
 * frame as it navigates (the window's page as it loads or reloads, the canvas's `about:srcdoc`
 * frame), and at once to what is already open; each document then keeps it. A sandboxed frame
 * that may not run scripts (an embed's) is left alone: a script there would only log an error.
 */
async function stillWindows(app: ElectronApplication): Promise<void> {
  const sheet = async (frame: Frame) => {
    if (frame.parentFrame() !== null) {
      const sandbox = await frame
        .frameElement()
        .then((element) => element.getAttribute("sandbox"))
        .catch(() => null);
      if (sandbox !== null && !sandbox.split(/\s+/).includes("allow-scripts")) return;
    }
    // A frame gone or navigating meanwhile gets it on its next navigation.
    await frame.evaluate(addNoMotionSheet, NO_MOTION_SHEET).catch(() => undefined);
  };
  const still = async (page: Page) => {
    page.on("framenavigated", (frame) => void sheet(frame));
    await page.emulateMedia({ reducedMotion: "reduce" }).catch(() => undefined);
    await Promise.all(page.frames().map(sheet));
  };
  app.on("window", (page) => void still(page));
  await Promise.all(app.windows().map(still));
}

/** How often {@link removeWhenFree} tries a folder still held, and how long it waits more each time. */
const REMOVE_RETRIES = { maxRetries: 40, retryDelay: 200 } as const;

/**
 * How long {@link removeWhenFree} may go on trying, at most: Node waits `retryDelay` more before
 * each try, so the waits add up to it times 1 + 2 + … + `maxRetries` (about 164 s).
 */
const REMOVE_WINDOW_MS =
  (REMOVE_RETRIES.retryDelay * REMOVE_RETRIES.maxRetries * (REMOVE_RETRIES.maxRetries + 1)) / 2;

/**
 * How long a test waits for a folder {@link removeWhenFree} is removing: its tries' waits
 * ({@link REMOVE_WINDOW_MS}) and 10 s for the tries themselves, so a folder freed on the last try is
 * still seen to go.
 */
export const REMOVE_POLL_MS = REMOVE_WINDOW_MS + 10_000;

/**
 * Removes `folder`, a test's temporary folder, once nothing holds it, and never fails (#1112).
 * After a close, Electron's own process can still hold the user data as it ends: on Windows,
 * Playwright starts Electron in a shell, the process a close waits for and kills, and on a busy
 * computer Electron's process took up to two minutes more to end once killed, keeping its `DIPS`
 * database open. It retries for about that long, 200 ms more between each try; a folder still held
 * after that is left in the temp folder, which the OS cleans up eventually.
 */
export function removeWhenFree(folder: string): Promise<void> {
  return rm(folder, { recursive: true, force: true, ...REMOVE_RETRIES }).catch(() => {
    // Left in the temp folder.
  });
}

/**
 * How long closing the app may take before its process is killed (#393). The app's own close (its
 * last save, the Recent thumbnail, closing the site file, quitting) takes under a second, and at
 * most about 15 s when its renderer doesn't answer. On a busy machine, Electron then took up to a
 * minute more to tear the process down after quitting, past the test's timeout.
 */
const CLOSE_TIMEOUT_MS = 30_000;

/** How long a process told to end (SIGTERM) may take before it is killed outright (SIGKILL). */
const KILL_TIMEOUT_MS = 5_000;

/**
 * How long the process may take to exit once Webforge says it has closed, before it is ended. All
 * that's left by then is Electron's teardown, which took 0.4–7 s on a quiet machine and 4–80 s on
 * a busy one (#534); the tests needn't wait for it.
 */
const TEARDOWN_GRACE_MS = 2_000;

/** What Webforge writes to stderr once it has closed (`E2E_CLOSED_LINE` in main's e2e-closed.ts). */
const CLOSED_LINE = "[webforge] closed";

/** An app from {@link closingWithin}: its `close()`, and a wait for it to close by itself. */
export type ClosingApp<App> = App & {
  /**
   * Waits until the app has closed by itself, as when its window is closed or it is told to quit
   * (call it first, then close the window), and ends its process as `close()` does.
   */
  untilClosed(): Promise<void>;
  /**
   * Resolves once Webforge says it has closed (its window gone, its site saved and closed), before
   * Electron tears the process down: how long Webforge's own close took, apart from that teardown,
   * which a busy machine slows (#1099). Never resolves for an app that doesn't say so.
   */
  readonly saidClosed: Promise<void>;
};

/** A launched Webforge, as {@link launchDesktopApp} returns it. */
export type WebforgeApp = ClosingApp<ElectronApplication>;

/**
 * The folder `app` keeps its user data in (preferences.json, backups, crash reports), as Electron
 * gives it: for a spec that reads it, the fixture's own or one a launch was given.
 */
export const userDataOf = (app: Pick<ElectronApplication, "evaluate">): Promise<string> =>
  app.evaluate(({ app: electron }) => electron.getPath("userData"));

/**
 * Ends `child` and, on Windows, every process it started: there, ending a process leaves its
 * children running, and an orphaned renderer or GPU process keeps the test's folders busy (EPERM).
 * Elsewhere Electron's helpers end with their parent. `force` kills outright (SIGKILL), which
 * Windows' `taskkill /F` always does. Resolves once that's done: at once elsewhere, and on
 * Windows when `taskkill` has ended the tree. It runs asynchronously: run synchronously, it stopped
 * the test's own timers for as long as it took to walk the process tree on a busy machine (#1099).
 */
function endProcess(child: ChildProcess, force = false): Promise<void> {
  if (process.platform === "win32" && child.pid !== undefined) {
    return new Promise((resolve) => {
      // An error is a process gone already, or exiting.
      execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => resolve());
    });
  }
  child.kill(force ? "SIGKILL" : "SIGTERM");
  return Promise.resolve();
}

/** Resolves once `child` writes Webforge's closed line to stderr; never without one. */
function closedLine(child: ChildProcess | undefined): Promise<void> {
  return new Promise((resolve) => {
    let seen = "";
    child?.stderr?.on("data", (data: Buffer) => {
      // A line can arrive in pieces; keep only the tail a split line could start in.
      seen = `${seen}${data.toString()}`;
      if (seen.includes(CLOSED_LINE)) resolve();
      seen = seen.slice(-CLOSED_LINE.length);
    });
  });
}

/**
 * `app`, its `close()` quitting it as Playwright's does, then ending its process once Webforge
 * says it has closed (its window gone, its site saved and closed) and the process hasn't exited
 * {@link TEARDOWN_GRACE_MS} later: only Electron's teardown is left by then (#534). An app that
 * never says so is killed once `timeoutMs` has passed. A process that doesn't end when told to
 * (SIGTERM) is killed outright (SIGKILL) `killTimeoutMs` later, so one stuck in its teardown can't
 * outlast the test either; one that still hasn't exited `killTimeoutMs` after that is left, so a
 * close never takes more than `timeoutMs` and twice `killTimeoutMs` (#1099). Closing it again (a
 * test that closes it, then its `afterEach`) waits for the first close.
 */
export function closingWithin<App extends Pick<ElectronApplication, "close" | "process">>(
  app: App,
  timeoutMs = CLOSE_TIMEOUT_MS,
  killTimeoutMs = KILL_TIMEOUT_MS,
): ClosingApp<App> {
  const close = app.close.bind(app);
  let started: ChildProcess | undefined;
  try {
    started = app.process();
  } catch {
    // Playwright's app has no process once it has closed by itself.
  }
  // Listened for from the launch on, so a line written before a test waits isn't missed.
  const announced = closedLine(started);
  let closed: Promise<void> | undefined;

  /** Starts `closing` and waits for it (given the process's exit), ending the process as above. */
  const settle = async (closing: (exited: Promise<void>) => Promise<void>) => {
    let child: ChildProcess;
    try {
      child = app.process();
    } catch {
      // Playwright's app has no process once it has closed by itself (a launch that handed its
      // site to a running Webforge): there is nothing left to close.
      return closing(Promise.resolve());
    }
    const exited =
      child.exitCode !== null || child.signalCode !== null
        ? Promise.resolve()
        : once(child, "exit").then(() => undefined);
    const done = closing(exited);
    const timers: ReturnType<typeof setTimeout>[] = [];
    /** Resolves with true after `ms`. */
    const after = (ms: number) =>
      new Promise<true>((resolve) => {
        timers.push(setTimeout(() => resolve(true), ms));
      });
    try {
      const ending = await Promise.race([
        done.then(() => "done" as const),
        announced.then(() => after(TEARDOWN_GRACE_MS)).then(() => "torn down slowly" as const),
        after(timeoutMs).then(() => "late" as const),
      ]);
      if (ending === "done") return;
      // Playwright's close settles once the process is gone; nothing waits on it after this.
      done.catch(() => undefined);
      // Ended when the process has exited and, on Windows, the processes it started with it.
      const ended = (killed: Promise<void>) => Promise.all([exited, killed]).then(() => false);
      if (await Promise.race([ended(endProcess(child)), after(killTimeoutMs)])) {
        await Promise.race([ended(endProcess(child, true)), after(killTimeoutMs)]);
      }
    } finally {
      for (const timer of timers) clearTimeout(timer);
    }
  };
  const closing = Object.assign(app, { saidClosed: announced }) as ClosingApp<App>;
  closing.close = () => {
    closed ??= settle(() => close());
    return closed;
  };
  closing.untilClosed = () => {
    // Done when the process has exited by itself.
    closed ??= settle((exited) => exited);
    return closed;
  };
  return closing;
}

/**
 * How long the app may take from its window opening to its first screen, the editor or the start
 * screen: the renderer loads and draws. Under a second on the developer's computer, but a cold
 * start on a busy Windows runner went past Playwright's 5 s default (#678). For a test's first wait
 * after a launch; {@link waitForCanvas} waits for the canvas too.
 */
export const APP_START_TIMEOUT_MS = 30_000;

/**
 * How long the app may take from its window opening to a canvas showing the site with its CSS: the
 * renderer loads, the canvas mounts, and the canvas styles worker compiles the site's Tailwind CSS
 * for the first time. That is a few seconds on the developer's computer, but the first compile on a
 * cold, busy CI runner went past Playwright's 5 s default (#296, Windows). The one place to tune it.
 */
export const CANVAS_START_TIMEOUT_MS = 30_000;

/**
 * Waits until `page`'s canvas shows the site with its compiled CSS (1.12) and the fonts it uses,
 * and the cover over it while it opens has gone (#1013), as a person waits.
 * - The styles and fonts change the layout when they arrive (a heading set in its font is wider or
 *   narrower), so clicks, hovers, drags and measurements wait for them.
 * - The cover takes the clicks until then: a click on the canvas lands on it and selects nothing
 *   (#1101). No click waits for it (#2340). Playwright checks that an iframe is its parent's hit
 *   target only where neither it nor an ancestor is transformed, and Puck scales the canvas's
 *   root (`transform: scale(zoom)`, at 100% too), so an ordinary click on the canvas lands on the
 *   cover, as a forced click or `page.mouse` does. `clickOnCanvas` checks the point itself.
 *
 * Like the launch, the wait doesn't count against the running test's timeout (#1582).
 */
export function waitForCanvas(page: Page): Promise<void> {
  return notCountedAgainstTest(() => canvasShown(page));
}

/**
 * Waits for the canvas, as {@link waitForCanvas} says. If its styles never come, the error says
 * the last of what main wrote, where a failed compile is logged with its reason (#2595).
 */
async function canvasShown(page: Page): Promise<void> {
  const canvas = page.frameLocator(CANVAS_FRAME);
  try {
    await expect(canvas.locator("style[data-webforge-site-css]")).toHaveCount(1, {
      timeout: CANVAS_START_TIMEOUT_MS,
    });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const output = mainOutputs.get(page.context());
    const written = output === undefined ? "(not captured)" : output().trim();
    throw await sayingInError(
      error,
      "main's output",
      `main's output, its last part: ${written === "" ? "(nothing)" : `\n${written}`}`,
    );
  }
  // A frame first: the styles have to be applied before the fonts they use start loading, and
  // `fonts.ready` resolves at once while nothing is loading yet.
  await canvas
    .locator("body")
    .evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => void document.fonts.ready.then(() => resolve())),
        ),
    );
  await expect(page.locator(".editor__canvas-cover")).toHaveCount(0, {
    timeout: CANVAS_START_TIMEOUT_MS,
  });
  await slowWhenAsked(page);
}

/**
 * How many times slower the renderer runs from the canvas showing, when the run asks
 * (`WEBFORGE_E2E_CPU_SLOWDOWN=3`): a busy runner on a fast computer, to check a test that waits on
 * timing, such as a drag, doesn't depend on it (anti-pattern 22). Unset, it runs at full speed.
 * Each page is slowed once: its DevTools session stays open, holding the throttle, while a test
 * waits for the canvas again.
 */
async function slowWhenAsked(page: Page): Promise<void> {
  const rate = Number(process.env.WEBFORGE_E2E_CPU_SLOWDOWN ?? "1");
  if (!(rate > 1) || slowed.has(page)) return;
  slowed.add(page);
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate });
}

/** The pages `slowWhenAsked` has slowed. */
const slowed = new WeakSet<Page>();

/**
 * Whether this system keeps secrets in an OS keychain Webforge supports: Windows' and macOS's
 * (ADR 0006 §5). Linux's CI runners have none.
 */
export const HAS_KEYCHAIN = process.platform === "win32" || process.platform === "darwin";

/**
 * Skips where there's no keychain, saying why it's needed (#1977): in a test, the test; in a
 * fixture, the test before the fixture goes on; at a file's top level, the whole file, before any
 * of its fixtures starts an app.
 */
export function needsKeychain(why: string): void {
  test.skip(!HAS_KEYCHAIN, why);
}
