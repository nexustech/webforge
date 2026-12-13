import type { App, BrowserWindow } from "electron";
import type { AppFeature, NamedFeature } from "./app-feature.js";
import { announceClosedForE2eTests } from "./e2e-closed.js";
import type { createFlushOnClose } from "./flush-on-close.js";
import { log, logFailure } from "./log.js";
import type { PreferencesStore } from "./preferences.js";
import type { createSitePicture } from "./site-picture.js";
import { defaultTimers, type Timers } from "./timers.js";

/** The parts of a window the lifecycle brings forward; a fake in tests. */
type MainWindow = Pick<BrowserWindow, "isMinimized" | "restore" | "show" | "focus">;

/**
 * What the app knows about itself as it runs, which its event handlers share: whether it is
 * quitting, a site macOS handed it before it was ready, the preferences once read, and its one
 * window (R13c: in one object, instead of flags the handlers closed over).
 */
export class AppLifecycle<W extends MainWindow = BrowserWindow> {
  /**
   * Set once the user quits, so a window that held its close back for a last save quits the app
   * afterwards (macOS keeps the app running when its last window closes).
   */
  quitting = false;
  /** Set once quitting has begun to close the site and exit, so it happens once. */
  exiting = false;
  /** A site double-clicked in Finder (P1) before the app was ready, to open once it is. */
  projectFromFinder: string | undefined;
  /** The preferences, once read; a window can't be created before. */
  preferences: PreferencesStore | undefined;
  /** Saves the renderer's last changes before its window closes (P2), once registered. */
  flushOnClose: ReturnType<typeof createFlushOnClose> | undefined;
  /** Pictures of the open site for the Recent list (#1175), once IPC is registered. */
  sitePicture: ReturnType<typeof createSitePicture> | undefined;

  readonly #windows: () => readonly W[];

  /** `windows` lists the app's windows (`BrowserWindow.getAllWindows`). */
  constructor(windows: () => readonly W[]) {
    this.#windows = windows;
  }

  /** The app's one window, or `undefined` while there is none (macOS, after closing it). */
  mainWindow(): W | undefined {
    return this.#windows()[0];
  }

  /** Brings the window to the front; `undefined` if there is none. */
  focusMainWindow(): W | undefined {
    const window = this.mainWindow();
    if (window !== undefined) {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    }
    return window;
  }
}

/**
 * How long quitting waits for the site to close, and the features' last work, before it exits
 * anyway: counted once the features' work before the site closes is done (#2003).
 */
const QUIT_CLOSE_WAIT_MS = 10_000;

/**
 * How long quitting waits for each feature's work before the site closes (`closing`, #2003): one
 * that hangs, such as a server that never says it has stopped, can't keep the site from closing.
 */
const FEATURE_CLOSING_WAIT_MS = 2_000;

/**
 * How long quitting waits for all the features' work before the site closes (#2003), however many
 * there are. It comes before {@link QUIT_CLOSE_WAIT_MS}, never out of it: a hung feature costs
 * quitting time, never the site's own time to close. Today's features finish in milliseconds.
 */
const CLOSING_WAIT_MS = 3_000;

/** The features as quitting is given them: each with its name, which a failure is logged by. */
type QuittingFeatures = readonly NamedFeature<Pick<AppFeature, "closing" | "quit">>[];

/**
 * Closes the site, then lets each feature finish its last work (`quit`, A12), then exits, whatever
 * closing does: so Webforge never lingers without a window, and a failure is logged.
 *
 * First each feature's `closing` runs, one after another in their order: each for at most
 * {@link FEATURE_CLOSING_WAIT_MS}, and all of them for at most {@link CLOSING_WAIT_MS}. One that
 * fails or runs out of time is logged by its name, and the next still runs; once the time for all
 * of them is up, no other starts. Then the site closes and the features finish, for at most
 * {@link QUIT_CLOSE_WAIT_MS}: at most {@link CLOSING_WAIT_MS} plus that in all.
 *
 * A site that fails to close still has the features finish, and a feature that fails stops none
 * of the others. `install` comes next, once every feature has finished and only if the site
 * closed in time: it starts a downloaded update's installer (0.5a), which ends a Webforge still
 * running, so nothing may still be writing. `releaseLock` runs then: a launch from then on opens
 * Webforge itself (#413).
 */
export async function closeThenExit(
  steps: {
    /** Closes the site. */
    close(): Promise<void>;
    readonly features?: QuittingFeatures;
    /** Last, once the site has closed and every feature has finished; never after the timeout. */
    install?(): void;
    releaseLock(): void;
    exit(code: number): void;
  },
  timers: Timers = defaultTimers,
): Promise<void> {
  const features = steps.features ?? [];
  /** Whether `work` settled within `ms`; its timer is cleared either way. */
  const within = async (work: Promise<void>, ms: number): Promise<boolean> => {
    let timer: unknown;
    try {
      const timedOut = new Promise<"timed-out">((resolve) => {
        timer = timers.setTimeout(() => resolve("timed-out"), ms);
      });
      return (await Promise.race([work, timedOut])) !== "timed-out";
    } finally {
      timers.clearTimeout(timer);
    }
  };
  /** A feature's `closing`, for at most {@link FEATURE_CLOSING_WAIT_MS}; never throws. */
  const beforeClose = async ({ name, feature }: QuittingFeatures[number]) => {
    try {
      if (feature.closing !== undefined) {
        if (!(await within(feature.closing(), FEATURE_CLOSING_WAIT_MS))) {
          log.error("Webforge closed the site before a feature had finished its work", {
            feature: name,
          });
        }
      }
    } catch (error) {
      logFailure("Webforge could not finish a feature's work before closing the site", error, {
        feature: name,
      });
    }
  };
  /** Every feature's `closing` in their order, for at most {@link CLOSING_WAIT_MS} in all. */
  const beforeCloseAll = async () => {
    let ended = false;
    let running: string | undefined;
    const each = async () => {
      for (const named of features) {
        if (ended) return;
        running = named.name;
        await beforeClose(named);
      }
      running = undefined;
    };
    if (!(await within(each(), CLOSING_WAIT_MS))) {
      ended = true;
      log.error("Webforge closed the site before the features had finished their work", {
        feature: running,
      });
    }
  };
  const finish = async ({ name, feature }: QuittingFeatures[number]) => {
    try {
      await feature.quit?.();
    } catch (error) {
      logFailure("Webforge could not finish a feature's work before quitting", error, {
        feature: name,
      });
    }
  };
  /** Whether the site closed: false if closing it failed. */
  const closing = async (): Promise<boolean> => {
    let closed = true;
    try {
      await steps.close();
    } catch (error) {
      closed = false;
      logFailure("Webforge could not close the site", error);
    }
    await Promise.all(features.map(finish));
    return closed;
  };
  let timer: unknown;
  try {
    // Never throws, and is over within its own time: the site's comes after it.
    await beforeCloseAll();
    const timedOut = new Promise<"timed-out">((resolve) => {
      timer = timers.setTimeout(() => resolve("timed-out"), QUIT_CLOSE_WAIT_MS);
    });
    const outcome = await Promise.race([closing(), timedOut]);
    if (outcome === "timed-out") {
      log.error("Webforge quit before the site had closed");
    } else if (outcome) {
      try {
        steps.install?.();
      } catch (error) {
        logFailure("Webforge could not install an update", error);
      }
    }
  } finally {
    timers.clearTimeout(timer);
    steps.releaseLock();
    steps.exit(0);
  }
}

/**
 * What quitting closes and finishes (#985). What a feature does before the site closes, or once it
 * has, is the feature's own (`closing`, `quit`, #2003): adding one changes nothing here.
 */
export type QuittingDeps = {
  readonly app: Pick<App, "on" | "quit" | "exit" | "releaseSingleInstanceLock" | "isPackaged">;
  readonly lifecycle: Pick<AppLifecycle, "quitting" | "exiting" | "preferences">;
  /** Whether this launch holds the single-instance lock: a second launch quits as well. */
  readonly primaryInstance: boolean;
  readonly session: { close(): Promise<void> };
  /** The features, by their names in `APP_FEATURE_ORDER`, which a failure is logged by. */
  readonly features: QuittingFeatures;
  /** Starts a downloaded update's installer (0.5a), if there is one. */
  readonly install: () => void;
};

/**
 * Quitting (#985): Webforge quits when its window closes, then lets each feature do what it must
 * before the site closes, closes the site, lets each feature finish, installs a downloaded update
 * and exits ({@link closeThenExit}).
 */
export function handleQuitting(deps: QuittingDeps): void {
  const { app, lifecycle, primaryInstance } = deps;
  app.on("before-quit", () => {
    lifecycle.quitting = true;
  });

  // Closing the site waits for work on its file (at most a few seconds, R13b), so quitting waits
  // for that, then exits. Not `app.quit()` again: once "will-quit" was held back, Electron ignores
  // it, and every window is closed by now anyway.
  app.on("will-quit", (event) => {
    event.preventDefault();
    if (lifecycle.exiting) return;
    lifecycle.exiting = true;
    void closeThenExit({
      // Each feature's work before the site closes, such as AI apps' server no longer taking
      // requests; then the site.
      close: () => deps.session.close(),
      // Then each feature's last work, such as My themes' and the Recent list's last writes, and
      // the preferences' last writes: a panel resized just before quitting keeps its size (#740).
      features: [
        ...deps.features,
        { name: "preferences", feature: { quit: async () => await lifecycle.preferences?.idle() } },
      ],
      // Last, once all of that has finished: a downloaded update's installer (0.5a), which ends a
      // Webforge still running.
      install: deps.install,
      // The site is saved and closed: a launch from now on opens Webforge itself, rather than
      // handing its site to this one, which on a busy computer can take up to a minute more to
      // end (#413).
      releaseLock: () => {
        if (primaryInstance) app.releaseSingleInstanceLock();
      },
      exit: (code) => {
        // Closed: what's left is Electron's teardown, which the E2E tests needn't wait for (#534).
        announceClosedForE2eTests(app.isPackaged);
        app.exit(code);
      },
    });
  });

  // Webforge quits when its window closes, on macOS too (spec/02 §1, #287): it's a one-window
  // app, and one left in the Dock with no window looks broken to the people it's for.
  app.on("window-all-closed", () => {
    app.quit();
  });
}
