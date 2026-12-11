import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page, type TestInfo } from "@playwright/test";
import { createSite, type SiteDoc } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import {
  closedIfItThrows,
  isRunning,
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
 * there again. That user data is removed with the test's, once its app has closed.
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
   * saves, an export): removed after the test, only once its app has closed (#2342).
   */
  readonly folder: string;
};

/** The app's run for a test: its first launch, how to start it again, and its folder. */
type Session = {
  readonly first: WebforgeApp;
  readonly relaunch: Relaunch;
  readonly folder: string;
};

/** How long a process the test closed may still be listed as running: Windows takes a moment. */
const GONE_WITHIN_MS = 10_000;

/** Those of `ids` still running after up to {@link GONE_WITHIN_MS}. */
async function stillRunning(ids: readonly (number | undefined)[]): Promise<readonly number[]> {
  const until = Date.now() + GONE_WITHIN_MS;
  for (;;) {
    const left = ids.filter((id): id is number => isRunning(id));
    if (left.length === 0 || Date.now() >= until) return left;
    await new Promise((settled) => setTimeout(settled, 200));
  }
}

/** How long a failed test's screenshot of the window may take: a hung renderer never gives one. */
const SCREENSHOT_TIMEOUT_MS = 5_000;

/**
 * Writes `file`'s site under a new folder in the system's temporary folder: the folder and its
 * file's path. A site that can't be written leaves no folder behind.
 */
function writeSiteFile(file: SiteFile): { readonly folder: string; readonly path: string } {
  // Never inside the repository, whose folders lint and the checks read.
  const folder = mkdtempSync(join(tmpdir(), "webforge-e2e-spec-"));
  try {
    const name = file.name ?? "Site";
    const path = join(folder, `${name}.wforge`);
    const store = ProjectStore.create(path, { name });
    try {
      const site = createSite({
        name,
        language: "en",
        homeTitle: "Home",
        notFoundTitle: "Page not found",
      });
      file.build(site, store);
      store.saveSite(site);
    } finally {
      store.close();
    }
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

  session: async ({ launch, siteFile }, use, testInfo) => {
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
    // Never inside the repository, whose folders lint and the checks read.
    const folder = mkdtempSync(join(tmpdir(), "webforge-e2e-test-"));
    // Every app the test launched, by process: none may still run as its folders go.
    const launched: (number | undefined)[] = [];
    // The user data of relaunches on new user data, removed with the test's.
    const freshUserData: string[] = [];
    let running: WebforgeApp | undefined;
    let window: Page | undefined;
    let first: WebforgeApp | undefined;
    /**
     * Removes the test's folders, only once its apps have gone (#2342): removed under a running
     * app, a site file could go before its last save. Called after the close has been awaited, so
     * it checks the order, not the timing; Windows may list a closed process for a moment, so it
     * waits a little before it says so, and then throws rather than remove anything.
     */
    const removeFolders = async () => {
      const left = await stillRunning(launched);
      if (left.length > 0) {
        throw new Error(
          `the test's folder ${folder} would be removed while its app still runs (process ${left.join(", ")}, #2342)`,
        );
      }
      void removeWhenFree(folder);
      if (written !== undefined) void removeWhenFree(written.folder);
      if (launch.userDataDir === undefined) void removeWhenFree(userDataDir);
      for (const made of freshUserData) void removeWhenFree(made);
    };
    try {
      running = await launchDesktopApp(given);
      launched.push(running.process().pid);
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
        launched.push(app.process().pid);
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
      await use({ first, relaunch, folder });
    } finally {
      try {
        // A failed test keeps what the window showed: the relaunched app's after a relaunch, else
        // the first app's. Kept whether or not the failure was expected.
        if (testInfo.status === "failed" || testInfo.status === "timedOut") {
          // The first app's window if it's still open: firstWindow() would wait for one to come.
          const shown = window ?? first?.windows()[0];
          if (shown !== undefined) await attachWindowShot(shown, testInfo, "window");
        }
        await running?.close();
      } finally {
        await removeFolders();
      }
    }
  },

  app: async ({ session }, use) => {
    await use(session.first);
  },

  relaunch: async ({ session }, use) => {
    await use(session.relaunch);
  },

  folder: async ({ session }, use) => {
    await use(session.folder);
  },

  page: async ({ app, launch }, use) => {
    const page = await app.firstWindow();
    if (launch.site !== false) await waitForCanvas(page);
    await use(page);
  },
});

export { expect };
