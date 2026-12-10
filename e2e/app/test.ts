import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { createSite, type SiteDoc } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { launchDesktopApp, removeWhenFree, type WebforgeApp, waitForCanvas } from "./launch.js";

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

/** The fixtures a spec's tests take. */
type Fixtures = {
  /** The launched app, closed after the test. */
  readonly app: WebforgeApp;
  /** Its first window, with the canvas waited for unless it starts without a site. */
  readonly page: Page;
};

/** Writes `file`'s site under a new folder in the system's temporary folder: its file's path. */
function writeSiteFile(file: SiteFile): { readonly folder: string; readonly path: string } {
  // Never inside the repository, whose folders lint and the checks read.
  const folder = mkdtempSync(join(tmpdir(), "webforge-e2e-spec-"));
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
}

/** Playwright's `test` for the app's specs, with {@link Fixtures} and {@link Options}. */
export const test = base.extend<Options & Fixtures>({
  launch: [{}, { option: true }],
  siteFile: [undefined, { option: true }],

  app: async ({ launch, siteFile }, use) => {
    const written = siteFile === undefined ? undefined : writeSiteFile(siteFile);
    const app = await launchDesktopApp({
      ...launch,
      args: [...(launch.args ?? []), ...(written === undefined ? [] : [written.path])],
    });
    try {
      await use(app);
    } finally {
      await app.close();
      if (written !== undefined) void removeWhenFree(written.folder);
    }
  },

  page: async ({ app, launch }, use, testInfo) => {
    const page = await app.firstWindow();
    if (launch.site !== false) await waitForCanvas(page);
    await use(page);
    // A failed test keeps what the window showed, as Playwright does for a browser page: an app's
    // window isn't one it opened, so it takes no screenshot of it itself. Kept whether or not the
    // failure was expected.
    if (testInfo.status === "failed" || testInfo.status === "timedOut") {
      const shot = await page.screenshot().catch(() => undefined);
      if (shot !== undefined) {
        await testInfo.attach("window", { body: shot, contentType: "image/png" });
      }
    }
  },
});

export { expect };
