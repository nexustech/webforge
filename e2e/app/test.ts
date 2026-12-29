import type { ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page, type TestInfo } from "@playwright/test";
import { createSite, type SiteDoc } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { shortLimit } from "@webforge/test-run/limits";
import { OPEN_WAIT } from "./budget.js";
import {
  closedIfItThrows,
  launchDesktopApp,
  newUserDataDir,
  removeWhenFree,
  type WebforgeApp,
  waitForCanvas,
} from "./launch.js";

// The app's specs' fixture (#1978): the app launched for the test and closed after it, its first
// window with the canvas waited for, and a site file of the test's own. A spec imports `test` and
// `expect` from here, and needs no launch or clean-up of its own (e2e/README.md, "How a new app
// spec starts"). It builds on `launch.ts`: `launchDesktopApp` (its start not counted against the
// test, #1582; a close that can't outlast the test, `closingWithin`; its own temporary folders
// removed), `waitForCanvas` and `removeWhenFree`.

/** What `launchDesktopApp` takes, as a test sets it with `test.use({ launch: … })`. */
type LaunchOptions = NonNullable<Parameters<typeof launchDesktopApp>[0]>;

/**
 * A site to open instead of a new, empty one: a new site named `name`, which `build` changes (its
 * pages, layout and media, with the store for files such as pictures) before it's saved.
 */
export type SiteFile = {
  /** The site's name, and its file's. "Site" by default. */
  readonly name?: string;
  /** Its language, as `createSite` takes it: "en" by default. */
  readonly language?: string;
  /** Its home page's title: "Home" by default. */
  readonly homeTitle?: string;
  /** Its "Page not found" page's title: "Page not found" by default. */
  readonly notFoundTitle?: string;
  /** Changes the new site before it's saved, as `createSite` made it. */
  readonly build: (site: SiteDoc, store: ProjectStore) => void;
};

/** The options a spec sets with `test.use`. */
type Options = {
  /** How the app launches: `launchDesktopApp`'s options. */
  readonly launch: LaunchOptions;
  /** A site file the app opens; a new, empty site when unset. */
  readonly siteFile: SiteFile | undefined;
};

/**
 * Closes the test's app, then launches it again on the same user data (#1979), as a person quits
 * and opens the app again: the launch's options as the test set them, with `options` over them (a
 * site file in `args`, `site: false`). The app it gives, and its first window with the canvas waited
 * for unless it starts without a site, are the test's from then on; it's closed after the test.
 *
 * Its preferences carry over in the user data, so `theme` and `tips`, which only a first launch
 * writes, aren't taken. The site it opens is the test's `siteFile` again, or one in `args` the test
 * keeps itself; without either it's a new, empty site, as the first's was removed as it closed.
 *
 * With `freshUserData`, it starts instead on user data of its own, new, as on another computer:
 * nothing the person's app kept carries over (preferences, their own themes, recent sites), so what
 * it shows of a site comes from the site file alone. The launch's `theme` and `tips` are written
 * there again. That user data is removed with the test's, once its app has closed. A `relaunch()`
 * after it, without `freshUserData`, starts on the test's first user data again.
 */
type Relaunch = (
  options?: Omit<LaunchOptions, "userDataDir" | "theme" | "tips"> & {
    readonly freshUserData?: boolean;
  },
) => Promise<{ readonly app: WebforgeApp; readonly page: Page }>;

/** Throws if `options` would have the app open `siteFile`'s site and another, or none. */
function checkSiteFile(siteFile: SiteFile | undefined, options: LaunchOptions): void {
  if (
    siteFile !== undefined &&
    (options.site === false ||
      (options.args ?? []).some((arg) => arg.toLowerCase().endsWith(".wforge")))
  ) {
    throw new Error("siteFile opens a site: it can't go with launch's site: false or a .wforge");
  }
}

/** The fixtures a spec's tests take. */
type Fixtures = {
  /** The launched app, closed after the test. */
  readonly app: WebforgeApp;
  /** Its first window, with the canvas waited for unless it starts without a site. */
  readonly page: Page;
  /** Starts the app again, on the same user data: see {@link Relaunch}. */
  readonly relaunch: Relaunch;
  /**
   * A folder of the test's own in the system's temporary folder, for the files it makes (a site it
   * saves, an export): removed after the test, only once its app has closed (#2342). It's made
   * before the app launches, so a spec's `launch` override can put there what the app opens (a site
   * file, a crash report), as `launch: async ({ launch, folder }, use) => ...`.
   */
  readonly folder: string;
};

/** The app's run for a test: its first launch, and how to start it again. */
type Session = {
  readonly first: WebforgeApp;
  readonly relaunch: Relaunch;
};

/**
 * The folders a test's session has taken to remove: the session removes them once its apps have
 * gone, or keeps one where an app still runs (#2342), so the folder's own teardown leaves them.
 */
const removedBySession = new Set<string>();

/** How long a process the test closed may take to be seen to exit. */
const GONE_WITHIN_MS = OPEN_WAIT;

/** A process a test launched, as Node keeps it: whether it has exited, and its id to name it by. */
type Launched = Pick<ChildProcess, "pid" | "exitCode" | "signalCode">;

/**
 * The process Playwright started `app` in, or none once the app has closed by itself (a launch
 * that handed its site to a running app), when Playwright throws rather than give it.
 */
function processOf(app: WebforgeApp): Launched | undefined {
  try {
    return app.process();
  } catch {
    return undefined;
  }
}

/**
 * Removes a test's folders once the apps it launched have gone (#2342): removed under a running
 * app, a site file could go before its last save. `children` are their processes, as Node keeps
 * them: one has gone once Node has seen it exit, never by its id, which Windows soon gives another
 * process. Called once the close has been awaited, so it checks the order, not the timing; it
 * waits up to `withinMs` for an exit Node hasn't seen yet. If one still runs, it keeps `folder`,
 * the test's own, and throws naming it and the process; `others` (the site file's folder, the user
 * data) go either way, as {@link removeWhenFree} waits until nothing holds them.
 *
 * On Windows, Playwright starts Electron in a shell, and that is the process here: Electron can
 * outlive it (`removeWhenFree`), so there the guard sees the shell's exit, and `removeWhenFree`'s
 * retries keep the folders until Electron lets go.
 */
export async function removeOnceGone(
  children: readonly Launched[],
  folder: string,
  others: readonly string[],
  withinMs = GONE_WITHIN_MS,
): Promise<void> {
  for (const other of others) void removeWhenFree(other);
  const exited = (child: Launched) => child.exitCode !== null || child.signalCode !== null;
  const until = Date.now() + withinMs;
  let left = children.filter((child) => !exited(child));
  while (left.length > 0 && Date.now() < until) {
    await new Promise((settled) => setTimeout(settled, 200));
    left = left.filter((child) => !exited(child));
  }
  if (left.length > 0) {
    throw new Error(
      `the test's folder ${folder} would be removed while its app still runs (process ${left.map((child) => child.pid).join(", ")}, #2342)`,
    );
  }
  void removeWhenFree(folder);
}

/** How long a failed test's screenshot of the window may take: a hung renderer never gives one. */
const SCREENSHOT_TIMEOUT_MS = shortLimit(
  5_000,
  "the test has failed already, and a hung window never gives one",
);

/**
 * Saves `file`'s site at `path`: a new site named `file.name` ("Site" without one), in `language`
 * (English), with its home page and "Page not found" page titled as `file` says ("Home" and "Page
 * not found"), as `file.build` changes it. The fixture's `siteFile` writes its
 * site with it, and a spec's `launch` override writes one in the test's `folder` the same way.
 */
export function writeSite(path: string, file: SiteFile): void {
  const name = file.name ?? "Site";
  const store = ProjectStore.create(path, { name });
  try {
    const site = createSite({
      name,
      language: file.language ?? "en",
      homeTitle: file.homeTitle ?? "Home",
      notFoundTitle: file.notFoundTitle ?? "Page not found",
    });
    file.build(site, store);
    store.saveSite(site);
  } finally {
    store.close();
  }
}

/**
 * Writes `file`'s site under a new folder in the system's temporary folder: the folder and its
 * file's path. A site that can't be written leaves no folder behind.
 */
function writeSiteFile(file: SiteFile): { readonly folder: string; readonly path: string } {
  // Never inside the repository, whose folders lint and the checks read.
  const folder = mkdtempSync(join(tmpdir(), "webforge-e2e-spec-"));
  try {
    const path = join(folder, `${file.name ?? "Site"}.wforge`);
    writeSite(path, file);
    return { folder, path };
  } catch (error) {
    void removeWhenFree(folder);
    throw error;
  }
}

/**
 * Keeps what `page` showed as the test's `name` attachment, as Playwright does for a browser page:
 * an app's window isn't one it opened, so it takes no screenshot of it itself. Nothing if the window
 * can't give one in time (a hung renderer never does).
 */
async function attachWindowShot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const shot = await page.screenshot({ timeout: SCREENSHOT_TIMEOUT_MS }).catch(() => undefined);
  if (shot !== undefined) await testInfo.attach(name, { body: shot, contentType: "image/png" });
}

/** Playwright's `test` for the app's specs, with {@link Fixtures} and {@link Options}. */
export const test = base.extend<Options & Fixtures & { readonly session: Session }>({
  launch: [{}, { option: true }],
  siteFile: [undefined, { option: true }],

  // Made before the session, which removes it once the test's apps have gone (#2342); removed here
  // only for a test that launched no app.
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from its first parameter, and this one needs none.
  folder: async ({}, use) => {
    // Never inside the repository, whose folders lint and the checks read.
    const folder = mkdtempSync(join(tmpdir(), "webforge-e2e-test-"));
    try {
      await use(folder);
    } finally {
      if (!removedBySession.delete(folder)) void removeWhenFree(folder);
    }
  },

  session: async ({ launch, siteFile, folder }, use, testInfo) => {
    checkSiteFile(siteFile, launch);
    const written = siteFile === undefined ? undefined : writeSiteFile(siteFile);
    // The test's own user data, unless it gives its own: kept until the test ends, not removed as
    // the app closes, so a relaunch finds it.
    const userDataDir = launch.userDataDir ?? newUserDataDir();
    const given = {
      ...launch,
      userDataDir,
      args: [...(launch.args ?? []), ...(written === undefined ? [] : [written.path])],
    };
    // Every app the test launched, by process: none may still run as its folders go.
    const launched: Launched[] = [];
    // The user data of relaunches on new user data, removed with the test's.
    const freshUserData: string[] = [];
    let running: WebforgeApp | undefined;
    let window: Page | undefined;
    let first: WebforgeApp | undefined;
    /** Removes the test's folders once its apps have gone ({@link removeOnceGone}). */
    const removeFolders = () =>
      removeOnceGone(launched, folder, [
        ...(written === undefined ? [] : [written.folder]),
        ...(launch.userDataDir === undefined ? [userDataDir] : []),
        ...freshUserData,
      ]);
    /** Keeps `app`'s process to check at the end, if Playwright still has one. */
    const track = (app: WebforgeApp) => {
      const child = processOf(app);
      if (child !== undefined) launched.push(child);
    };
    /**
     * Ends the test's run: a failed test's screenshot, the app closed, then its folders removed
     * once its apps have gone. The close's own error is thrown after the folders, never hidden by
     * the guard's.
     */
    const endSession = async () => {
      // The close's own error, kept to throw after the folders: the guard's would hide it.
      let closing: { readonly error: unknown } | undefined;
      // A failed test keeps what the window showed: the relaunched app's after a relaunch, else
      // the first app's. Kept whether or not the failure was expected. A shot that fails doesn't
      // stop the close.
      if (testInfo.status === "failed" || testInfo.status === "timedOut") {
        try {
          // The first app's window if it's still open: firstWindow() would wait for one to come.
          const shown = window ?? first?.windows()[0];
          if (shown !== undefined) await attachWindowShot(shown, testInfo, "window");
        } catch {
          // The test's own failure is the one to report.
        }
      }
      try {
        await running?.close();
      } catch (error) {
        closing = { error };
      }
      try {
        await removeFolders();
      } catch (guard) {
        // An app that wouldn't close is the fault; the guard's report is what it led to.
        if (closing !== undefined) {
          throw new AggregateError(
            [closing.error, guard],
            "the app didn't close, so its test's folder was kept",
          );
        }
        throw guard;
      }
      if (closing !== undefined) throw closing.error;
    };
    // From here the session's end removes the folder, once its apps have gone.
    removedBySession.add(folder);
    try {
      running = await launchDesktopApp(given);
      track(running);
      first = running;
      const relaunch: Relaunch = async ({ freshUserData: fresh = false, ...options } = {}) => {
        checkSiteFile(siteFile, options);
        // Closed first: its single-instance lock, which the user data folder keys, would end the
        // next app at once.
        await running?.close();
        running = undefined;
        window = undefined;
        const next = { ...given, ...options, userDataDir: fresh ? newUserDataDir() : userDataDir };
        if (fresh) freshUserData.push(next.userDataDir);
        const app = await launchDesktopApp(next);
        track(app);
        let page: Page | undefined;
        await closedIfItThrows(app, async () => {
          page = await app.firstWindow();
          if (next.site !== false) await waitForCanvas(page);
        });
        if (page === undefined) throw new Error("the relaunched app gave no window");
        running = app;
        window = page;
        return { app, page };
      };
      await use({ first, relaunch });
    } finally {
      await endSession();
    }
  },

  app: async ({ session }, use) => {
    await use(session.first);
  },

  relaunch: async ({ session }, use) => {
    await use(session.relaunch);
  },

  page: async ({ app, launch }, use) => {
    const page = await app.firstWindow();
    if (launch.site !== false) await waitForCanvas(page);
    await use(page);
  },
});

export { expect };
