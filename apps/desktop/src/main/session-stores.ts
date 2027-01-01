import type { SiteDoc } from "@webforge/model";
import { type FileIdentity, ProjectStore, type StoredFormats } from "@webforge/storage";
import { timeStep, writeTimer } from "./step-timings.js";

/** Told which file a new site's is, once it's at its path and before it's opened there (#3162). */
export type Placed = (file: FileIdentity) => void;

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
  /**
   * Creates a site's file; `ProjectStore.create` unless a test wraps it. `placed` is told once the
   * file is at its path, before it's opened there (#3162).
   */
  readonly createStore?: (path: string, name: string, placed: Placed) => ProjectStore;
};

/** A site's file opened and read, which isn't the open site yet; `site` is none for an empty one. */
export type OpenedSite = { readonly store: ProjectStore; readonly site: SiteDoc | undefined };

/**
 * Reads the site in `store`, just opened, so one this version can't read never counts as open, and
 * is never backed up over its good backups (#3164). Closes the store when it can't, and throws why.
 */
export function readAsOpened(store: ProjectStore): OpenedSite {
  try {
    return { store, site: store.isEmpty() ? undefined : store.readSite() };
  } catch (error) {
    store.close();
    throw error;
  }
}

/** A `ProjectSession`'s ways to a site's file: the options' own, or the storage's. */
export type SessionStores = Required<Pick<SessionStoreOptions, "openStore" | "createStore">>;

/**
 * `options`' ways to a site's file, each the storage's own where it gives none: opening with the
 * format-change hook and the E2E tests' write timings, creating with the step timings.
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
      options.createStore ??
      ((path, name, placed) => ProjectStore.create(path, { name, timed: timeStep, placed })),
  };
}
