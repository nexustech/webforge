import { ProjectStore, type StagedProject, type StoredFormats } from "@webforge/storage";
import { logFailure } from "./log.js";
import { type NewSiteFill, newSiteImporter } from "./new-site.js";
import { timeStep, writeTimer } from "./step-timings.js";
import type { StorageWriter } from "./storage-writer.js";

/** How a `ProjectSession` gets a site's file, each injectable for tests. */
export type SessionStoreOptions = {
  /** Opens a site's file; `ProjectStore.open` unless a test wraps it. */
  readonly openStore?: (path: string) => ProjectStore;
  /**
   * Keeps the site's file as an older Webforge wrote it, before the first write that changes its
   * format (#1525, UC-2): the backups' `keepBeforeUpdate`. If it throws, the write is refused, and
   * a commit says why (`no-copy`). Told the site's id and the formats the file is in.
   */
  readonly beforeFormatChange?: (
    path: string,
    kept: { readonly projectId: string } & StoredFormats,
  ) => void;
  /** Creates a site's file; `ProjectStore.create` unless a test wraps it. */
  readonly createStore?: (path: string, name: string) => ProjectStore;
  /** Creates a site's file to fill before it's placed; `ProjectStore.stage` unless a test wraps it. */
  readonly stageStore?: (path: string, name: string) => StagedProject;
};

/** A `ProjectSession`'s ways to a site's file: the options' own, or the storage's. */
export type SessionStores = {
  readonly openStore: (path: string) => ProjectStore;
  readonly createStore: (path: string, name: string) => ProjectStore;
  readonly stageStore: (path: string, name: string) => StagedProject;
};

/**
 * `options`' ways to a site's file, each the storage's own where it gives none: opening with the
 * format-change hook and the E2E tests' write timings, creating and staging with the step timings.
 */
export function sessionStores(options: SessionStoreOptions): SessionStores {
  const keep = options.beforeFormatChange;
  return {
    openStore:
      options.openStore ??
      ((path) => {
        // The hook runs at a later write, by when the store is there to say what it holds.
        let opened: ProjectStore | undefined;
        opened = ProjectStore.open(path, {
          ...(keep === undefined
            ? {}
            : {
                beforeFormatChange: (formats: StoredFormats) => {
                  if (opened !== undefined) {
                    keep(path, { projectId: opened.info.projectId, ...formats });
                  }
                },
              }),
          // Each write's two parts, for the E2E tests' step timings only (#1621).
          ...(writeTimer === undefined ? {} : { timedWrite: writeTimer }),
        });
        return opened;
      }),
    createStore:
      options.createStore ?? ((path, name) => ProjectStore.create(path, { name, timed: timeStep })),
    stageStore:
      options.stageStore ?? ((path, name) => ProjectStore.stage(path, { name, timed: timeStep })),
  };
}

/**
 * A new site's file at `path`, filled as New Site asked, if it did. A site New Site fills is
 * built and filled under a temporary name beside `path`, then moved over it (#1870): a file there
 * is replaced only by a whole new site, so a fill that fails (a damaged template image, a full
 * disk) or a crash leaves it as it was, and the temporary file goes. Its images go through
 * `writer`.
 */
export async function newSiteStore(
  stores: SessionStores,
  writer: StorageWriter,
  path: string,
  name: string,
  newSite?: NewSiteFill,
): Promise<ProjectStore> {
  if (newSite === undefined) return stores.createStore(path, name);
  const staged = stores.stageStore(path, name);
  try {
    await newSite.fill({
      store: staged.store,
      ...newSiteImporter(writer, staged.tempPath),
    });
    return staged.place();
  } catch (error) {
    try {
      staged.discard();
    } catch (discardError) {
      // The fill's own error is the one to report.
      logFailure("Webforge could not remove a new site it couldn't make", discardError);
    }
    throw error;
  }
}
