import type { SiteDoc, VersionReason } from "@webforge/model";
import { buildSiteFile, type CreateStepTimer, ProjectStore } from "@webforge/storage";
import type { NewSiteToMake } from "./new-site.js";
import { createOpenQueue } from "./open-queue.js";
import type { ProjectDeps } from "./project-ipc.js";
import { ProjectSession, type ProjectSessionOptions } from "./project-session.js";
import type { ProjectSessionEvents } from "./project-session-events.js";
import type { SessionSite } from "./session-site.js";
import { inlineSiteReaders } from "./site/site-readers.test-helper.js";
import { inlineStorageWriter } from "./storage-writer.test-helper.js";

/**
 * A {@link ProjectSession} for a test (#1989): told `events`, made with `options`, and storing
 * imports with the inline storage writer unless `options` gives a writer.
 */
export function sessionForTest(
  events: ProjectSessionEvents = {},
  options: Partial<ProjectSessionOptions> = {},
): ProjectSession {
  return new ProjectSession(events, {
    ...options,
    writer: options.writer ?? inlineStorageWriter(),
    // No window to convert a picture in, unless the test gives one.
    pictures: options.pictures ?? {
      convert: async () => ({ status: "failed", reason: "not-converted" }),
    },
  });
}

/**
 * A new site named `name` holding `site`, for a test to have a session create: its file is built on
 * the calling thread, as the storage writer's thread builds one (#2751). `timed` runs each step, so
 * a test can fail one; `beforeOpen` is what's done once it's made, by default nothing to save.
 */
export function newSiteOf(
  name: string,
  site: SiteDoc,
  { timed, ...options }: { timed?: CreateStepTimer } & Partial<NewSiteToMake> = {},
): NewSiteToMake {
  return {
    build: async (_writer, path) => buildSiteFile(path, name, { assets: [], site }, timed),
    beforeOpen: async () => "go",
    ...options,
  };
}

/** A site's file at `path`, holding `site` and a version of it named "First", whose id is given back. */
export function siteFileWithVersion(
  path: string,
  site: SiteDoc,
  reason: VersionReason = "manual",
): string {
  const store = ProjectStore.create(path, { name: site.settings.general.name });
  try {
    store.saveSite(site);
    return store.saveVersion("First", reason).id;
  } finally {
    store.close();
  }
}

/** The open site, as a call for its opening reaches it (R6, #663). */
export function scoped(session: ProjectSession): SessionSite {
  return session.forSession(session.current()?.sessionId ?? "");
}

/**
 * What the site's calls work with, for a test (#2003): the session and dialogs it gives, and for
 * the rest stand-ins that do nothing a test would notice, and a queue of its own, unless
 * `overrides` gives one.
 *
 * - **recovery:** offers no backups, so a damaged site fails as it is, and its dialogs throw if
 *   they're asked.
 * - **recent:** empty, and remembers nothing.
 * - **beforeSwitch, saveAgain, flush:** the site's changes are saved, so it may go.
 * - **readers:** a site's ZIP or a version is read and built on this thread.
 * - **chosen, asking:** do nothing.
 * - **forPage:** the page that asks is never replaced.
 * - **template:** throws for every template, as no test's site is made from one unless given.
 * - **country:** the United States, so a site keeps its template's `en`.
 * - **keptCopies:** no site has a copy from before an update.
 */
export function projectDepsForTest(
  overrides: Pick<ProjectDeps, "session" | "dialogs"> & Partial<ProjectDeps>,
): ProjectDeps {
  const unasked = (): never => {
    throw new Error("The backups' dialogs aren't asked in this test");
  };
  const unrestored = (): never => {
    throw new Error("No backup is restored in this test");
  };
  return {
    recovery: {
      backups: { list: () => [], restore: unrestored },
      check: unasked,
      dialogs: () => ({ ask: unasked, chooseBackup: unasked, notPutBack: unasked }),
    },
    recent: {
      list: async () => [],
      pathOf: async () => undefined,
      remove: async () => undefined,
      setPinned: async () => undefined,
      clearUnpinned: async () => undefined,
    },
    beforeSwitch: async () => "go",
    saveAgain: async (left) => left,
    readers: inlineSiteReaders(),
    template: (id) => {
      throw new Error(`No template ${id} in this test`);
    },
    country: () => "US",
    flush: async () => "saved",
    keptCopies: {
      backups: { keptBeforeUpdate: () => undefined },
      version: "0.0.0-test",
    },
    chosen: () => undefined,
    asking: () => undefined,
    queue: createOpenQueue(),
    forPage: (work) => work(),
    ...overrides,
  };
}
