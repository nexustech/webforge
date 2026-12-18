import { randomUUID } from "node:crypto";
import { basename, extname } from "node:path";
import { t } from "@webforge/i18n/main";
import {
  type SiteDoc,
  type SiteDocumentChange,
  SiteFormatError,
  siteDocuments,
  validateSiteChanges,
} from "@webforge/model";
import {
  detectSyncFolder,
  ProjectFileError,
  type ProjectFileErrorCode,
  ProjectStore,
  ReadOnlyProjectError,
  reachableBlobs,
  type StagedProject,
  type StoredBlob,
  type StoredFormats,
  type VersionManifest,
} from "@webforge/storage";
import type { StaleReason } from "../shared/ipc/project.js";
import type {
  CleanUpVersionsResult,
  ListVersionsResult,
  ReadVersionSiteResult,
} from "../shared/ipc/versions.js";
import type {
  CommitResult,
  ProjectFailureReason,
  ProjectResult,
  ProjectSummary,
  ReadSiteResult,
  SiteUiChange,
  SiteUiState,
  UiStateResult,
} from "../shared/ipc-contract.js";
import {
  type WriterJobType,
  type WriterOutcomeOf,
  type WriterRequestOf,
  writerOutcome,
} from "../shared/storage-writer-protocol.js";
import { KeepCopyError } from "./backups.js";
import { localDay, takeDailyVersion } from "./daily-version.js";
import { setUiState, uiState } from "./editor-state.js";
import { exportChoices, setExportChoices } from "./export/export-choices.js";
import { log, logFailure } from "./log.js";
import { type NewSiteFill, newSiteImporter } from "./new-site.js";
import { importFile, readMedia, storeBlobs, storeCopiedMedia } from "./site/site-media.js";
import { samePath, withProjectExtension } from "./site/site-paths.js";
import { type SiteStore, storeFailure } from "./site/site-store.js";
import {
  addVersionPicture,
  deleteVersion,
  listVersions,
  readVersionSite,
  saveVersion,
  updateVersion,
  versionPackage,
} from "./site/site-versions.js";
import { saveSiteZip } from "./site/site-zip.js";
import { timeStep, timeStepLater, writeTimer } from "./step-timings.js";
import type { StorageWriter } from "./storage-writer.js";
import { createStoreGate, type GateKind, type StoreGate } from "./store-gate.js";

/** Operations of a site: each its module's function of the site, then the call's own arguments. */
export type SiteOperations = Readonly<
  Record<string, (site: SiteStore, ...args: never[]) => unknown>
>;

/**
 * The open site's operations that need nothing but the site (A13), each its own module's function
 * of the site and the call's arguments. {@link SessionSite} has each without the site, and
 * {@link ProjectSession.forSession} binds each to the site of an opening, so an operation is added
 * here once (#2418). One that needs more of the session, or does more, is written out in both.
 */
const SITE_OPERATIONS = {
  /** The bytes of a Media file in the site, by hash; never a site document. */
  readMedia,
  /** Imports a file as Media item `mediaId`'s asset (1.16, R13b). */
  importFile,
  /** Stores a pasted Media item's bytes, unless the site has them (1.25). */
  storeCopiedMedia,
  /** Stores files' bytes for the site's code, all or none (Download and bundle, 3.9). */
  storeBlobs,
  /** What the person chose for the site's last export (3.3); the defaults once it isn't open. */
  exportChoices,
  /** Remembers the person's export choices with the site; nothing once it isn't open. */
  setExportChoices,
  /** Saves a copy of the site as a ZIP at `path` (4.7); `canceled` once it isn't open. */
  saveSiteZip,
  /** Saves the site's file as it is as a version (4.6). */
  saveVersion,
  /** Renames a version or keeps it (#1484, #1494). */
  updateVersion,
  /** Gives a version its picture, drawn after it was saved (#1561). */
  addVersionPicture,
  /** Deletes a version (4.6). */
  deleteVersion,
  /** A version as a site of its own, to open as a new site (4.6, P5). */
  versionPackage,
} as const satisfies SiteOperations;

/**
 * `operations` as the calls of one site: each without its first argument, the site. One whose
 * first argument isn't a site is `never`, though {@link SITE_OPERATIONS} refuses one first.
 */
export type BoundToSite<Operations> = {
  readonly [Name in keyof Operations]: Operations[Name] extends (
    site: SiteStore,
    ...args: infer Args extends readonly unknown[]
  ) => infer Answer
    ? (...args: Args) => Answer
    : never;
};

/** Each of `operations`, called with `site` before the call's own arguments. */
export function bindToSite<Operations extends SiteOperations>(
  operations: Operations,
  site: SiteStore,
): BoundToSite<Operations> {
  const bound = Object.entries(operations).map(([name, operation]) => [
    name,
    (...args: never[]) => operation(site, ...args),
  ]);
  // `Object.fromEntries` can't give a mapped type its keys: each entry is the operation of its
  // name, bound to the site, as `bindToSite`'s test holds.
  return Object.fromEntries(bound) as BoundToSite<Operations>;
}

/**
 * The open site as one renderer's call may read or change it (R6, #663):
 * {@link ProjectSession.forSession}, the only way to its Media, its export choices and its copy as
 * a ZIP. Each method checks the session again, so a call that waited (for a dialog, the clipboard,
 * or an export) while a hand-off replaced the site reads and changes nothing in the new one. Each is
 * an operation of its own module on {@link ProjectSession.site} (A13): {@link SITE_OPERATIONS},
 * and the four written out here.
 */
export type SessionSite = BoundToSite<typeof SITE_OPERATIONS> & {
  /** The open site, or `null`. */
  current(): ProjectSummary | null;
  /** Why the call can't use the open site now (see {@link ProjectSession.staleReason}). */
  staleReason(): StaleReason | undefined;
  /** The site's versions and the space they take (4.6); with the session's own clean-up. */
  listVersions(): Promise<ListVersionsResult>;
  /**
   * A version's site, to preview or restore it (4.6); its Media is kept for Undo and Redo once
   * read.
   */
  readVersionSite(id: string): Promise<ReadVersionSiteResult>;
};

const FAILURE_REASONS = {
  "not-found": "not-found",
  "not-a-project": "not-a-project",
  corrupt: "corrupt",
  "unexpected-schema": "unexpected-schema",
  "newer-format": "newer-format",
  "older-format": "older-format",
} as const satisfies Record<ProjectFileErrorCode, ProjectFailureReason>;

function summarise(store: ProjectStore, path: string, sessionId: string): ProjectSummary {
  const { name, formatVersion } = store.info;
  return {
    sessionId,
    name,
    fileName: basename(path),
    formatVersion,
    syncService: detectSyncFolder(path) ?? null,
  };
}

function failure(error: unknown): ProjectResult {
  // The error's name and code say what went wrong; paths and file contents are never logged.
  logFailure("Webforge could not create or open a site", error);
  return {
    status: "failed",
    reason: error instanceof ProjectFileError ? FAILURE_REASONS[error.code] : "unknown",
  };
}

/**
 * `outcome`, unless it doesn't fit what was asked: a put that names a hash for each file it was
 * given, or none at all. One that names more or fewer is that job's failure, so no hash it names
 * is kept as one Undo can bring back.
 */
function fitted<T extends WriterJobType>(
  type: T,
  request: WriterRequestOf<T>,
  outcome: WriterOutcomeOf<T>,
): WriterOutcomeOf<T> {
  const asked = "blobs" in request && Array.isArray(request.blobs) ? request.blobs.length : null;
  return asked !== null && outcome.status === "put" && outcome.hashes.length !== asked
    ? writerOutcome(type, undefined)
    : outcome;
}

/** The blobs a storage writer's job says it stored, in the file: a store's, or a put's. */
function storedHashes(outcome: WriterOutcomeOf<WriterJobType>): readonly string[] {
  return outcome.status === "stored" || outcome.status === "put" ? outcome.hashes : [];
}

/**
 * Work with the open site's store while it holds the gate's shared side (R13b), for the main
 * process's other users of the file, such as backups. Gives `undefined` without running `work`
 * when the site it was given for has closed meanwhile.
 */
export type SiteStoreAccess = <T>(
  work: (store: ProjectStore) => T | Promise<T>,
) => Promise<T | undefined>;

/**
 * What a {@link ProjectSession} tells its listeners, e.g. the backup schedule and the app's
 * features (A12).
 */
export type ProjectSessionEvents = {
  /** A site was opened or created; `access` reaches its store through the gate. */
  opened?(access: SiteStoreAccess, path: string): void;
  /** Changes to the open site were saved. */
  committed?(): void;
  /** The open site was closed. */
  closed?(): void;
};

/** How long closing the site waits for work on it before closing anyway (R13b). */
export const CLOSE_WAIT_MS = 5_000;

/**
 * How long the storage writer may clean a closing site's file up before it is stopped, so a writer
 * that doesn't answer can't hold up opening the next site (#664). SQLite rolls back what it had
 * done the next time the file opens. Stopping can't cut a statement short, so `SiteFileWriter`
 * VACUUMs only a file small enough to finish well inside this.
 */
export const CLEAN_UP_WAIT_MS = 5_000;

/**
 * After a clean-up whose collection committed, `store`'s new mark for Clean up's suggestion
 * (#2255): nothing this sitting left is unreferenced any more, and a VACUUM may have numbered the
 * blobs afresh. Not after a collection that failed: this sitting's leftovers are still there, and
 * must stay above the mark, uncounted. A mark it can't read is logged, never the clean-up's own
 * result lost to it.
 */
function noteCleanedUp(store: ProjectStore): void {
  try {
    store.noteCleanedUp();
  } catch (error) {
    logFailure("Webforge could not note where a clean-up left a site file", error);
  }
}

/** What a {@link ProjectSession} is made with, injectable for tests. */
export type ProjectSessionOptions = {
  /** Who may use the open site's file when: the main process, or the storage writer (R13b). */
  readonly gate?: StoreGate;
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
   * Saves the daily version before the first change of the day (F-SITE-4), keeping `kept()` of
   * Webforge's own versions; none without it, as in most tests.
   */
  readonly dailyVersion?: { readonly kept: () => number };
  /** Creates a site's file; `ProjectStore.create` unless a test wraps it. */
  readonly createStore?: (path: string, name: string) => ProjectStore;
  /** Creates a site's file to fill before it's placed; `ProjectStore.stage` unless a test wraps it. */
  readonly stageStore?: (path: string, name: string) => StagedProject;
  /**
   * Stores imports off the main thread (R13b, ADR 0013): the storage writer thread in the app, and
   * in tests too, or the inline writer of `storage-writer.test-helper.ts` (`sessionForTest`).
   */
  readonly writer: StorageWriter;
  /**
   * How long a closing site's clean-up may run before the writer is stopped:
   * {@link CLEAN_UP_WAIT_MS}, unless a test gives it longer (#2244), so it checks the clean-up's
   * work and not the machine's speed.
   */
  readonly cleanUpWaitMs?: number;
};

/**
 * The site open in the main process. At most one site is open at a time; opening or creating
 * another replaces it only once the new one is open, so a failure keeps the current site.
 *
 * Every use of the open site's file goes through the store gate (R13b): reads and saves on its
 * shared side, closing on its exclusive side, after the work before it.
 */
export class ProjectSession {
  #store: ProjectStore | undefined;
  #path: string | undefined;
  /** The open site as last read or saved; commits are checked against it. */
  #site: SiteDoc | undefined;
  /** This opening of the open site (R6): new each time a site is opened or created. */
  #sessionId: string | undefined;
  /** The listeners, in the order they were added; see {@link ProjectSession.listen}. */
  readonly #listeners: ProjectSessionEvents[];
  readonly #gate: StoreGate;
  readonly #openStore: (path: string) => ProjectStore;
  readonly #createStore: (path: string, name: string) => ProjectStore;
  readonly #stageStore: (path: string, name: string) => StagedProject;
  readonly #writer: StorageWriter;
  readonly #cleanUpWaitMs: number;
  readonly #dailyVersion: ProjectSessionOptions["dailyVersion"];
  /** The opening and day the daily version was last looked for: one look a day, not a commit. */
  #dailyChecked: string | undefined;
  /** The import the storage writer is writing to the open site's file now, holding the gate. */
  #writing: object | undefined;
  /**
   * The blobs a clean-up of the open site keeps though nothing in the file names them now
   * (Version History's Clean up, 4.6): what this opening stored or imported, what the working copy
   * reached before its first change, and what a version read this opening (to restore) reaches.
   * Undo can bring any of them back.
   */
  #undoable = new Set<string>();
  /**
   * Whether {@link #undoable} has what the working copy reached before this opening's first
   * change: `pending` until that change or a clean-up, `lost` when it couldn't be read, after which
   * Clean up can't know what Undo needs and does nothing.
   */
  #openReach: "pending" | "taken" | "lost" = "pending";
  /** Manifests held for later (4.5's publish), whose blobs a clean-up keeps; see {@link holdManifest}. */
  readonly #held = new Set<VersionManifest>();
  /**
   * Whether this opening saved a change: its close may then give back space a clean-up left free,
   * since it writes the file anyway (#2247). An unedited close writes nothing (#661).
   */
  #edited = false;

  constructor(events: ProjectSessionEvents, options: ProjectSessionOptions) {
    this.#listeners = [events];
    this.#gate = options.gate ?? createStoreGate();
    const keep = options.beforeFormatChange;
    this.#openStore =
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
      });
    this.#createStore =
      options.createStore ?? ((path, name) => ProjectStore.create(path, { name, timed: timeStep }));
    this.#stageStore =
      options.stageStore ?? ((path, name) => ProjectStore.stage(path, { name, timed: timeStep }));
    this.#writer = options.writer;
    this.#cleanUpWaitMs = options.cleanUpWaitMs ?? CLEAN_UP_WAIT_MS;
    this.#dailyVersion = options.dailyVersion;
  }

  /**
   * Tells `events` too as sites open, are saved and close (A12): a site replaced by a hand-off
   * closes as any other.
   */
  listen(events: ProjectSessionEvents): void {
    this.#listeners.push(events);
  }

  /**
   * Tells every listener of `event`, in order. One that throws is logged by its code only, and the
   * others are still told: a feature's failure never stops a site opening, saving or closing.
   */
  #tell<E extends keyof ProjectSessionEvents>(
    event: E,
    ...args: Parameters<NonNullable<ProjectSessionEvents[E]>>
  ): void {
    for (const listener of this.#listeners) {
      try {
        (listener[event] as ((...each: typeof args) => void) | undefined)?.(...args);
      } catch (error) {
        logFailure(`Webforge could not act on the site being ${event}`, error);
      }
    }
  }

  /** The open site's file, for the main process only (never sent to the renderer). */
  currentPath(): string | undefined {
    return this.#path;
  }

  /** The open site, or `null`. */
  current(): ProjectSummary | null {
    return this.#store === undefined || this.#path === undefined || this.#sessionId === undefined
      ? null
      : summarise(this.#store, this.#path, this.#sessionId);
  }

  /**
   * Why a call from a renderer loaded for opening `sessionId` can't change the open site: none is
   * open, or another one has opened since (`stale-session`, R6), as when a hand-off replaced the
   * site while a save was on its way. `undefined`: it is the open site's.
   */
  staleReason(sessionId: string): StaleReason | undefined {
    return this.#staleFor(sessionId);
  }

  /**
   * The open site's project id, which stays with its file (copies too), or `undefined` when none
   * is open. What's kept for the site on this computer is kept under it: its backups, the code its
   * owner trusts (#649).
   */
  projectId(): string | undefined {
    return this.#store?.info.projectId;
  }

  /**
   * The open site for a call from a renderer loaded for opening `sessionId` (R6): it reads no Media
   * bytes and stores nothing once another site has opened, however long the call waited before it
   * did (for a dialog, the clipboard, or the gate), and says why (`stale-session`). An export or a
   * preview takes it once, when it starts, and reads its Media through it (#663).
   */
  forSession(sessionId: string): SessionSite {
    const site = this.site(sessionId);
    return {
      ...bindToSite(SITE_OPERATIONS, site),
      current: () => this.current(),
      staleReason: () => site.staleReason(),
      listVersions: () => listVersions(site, (store) => this.#cleanUpKeep(store)),
      readVersionSite: async (id) => {
        const read = await readVersionSite(site, id);
        // Restored, Undo and Redo can bring its pages back, with what they name.
        if (read.status === "ok") {
          for (const hash of reachableBlobs(siteDocuments(read.site))) this.#undoable.add(hash);
        }
        return read;
      },
    };
  }

  /**
   * The bytes of a Media file in whichever site is open, by hash: for the `media://` protocol only,
   * whose addresses name a file by its hash, not by the opening (1.16). A page that outlived its
   * site gets the next one's file of that hash at most, read-only, until it reloads.
   */
  readOpenMedia(hash: string): Promise<StoredBlob | undefined> {
    return readMedia(this.site(), hash);
  }

  /**
   * The open site's store for opening `sessionId`, or for whichever site is open without one
   * (A13): the one way the site's operations reach it, through the gate (R13b), checking the
   * opening again once the gate lets them in.
   */
  site(sessionId?: string): SiteStore {
    const writer = this.#writer;
    return {
      staleReason: () => this.#staleFor(sessionId),
      openPath: () => this.#path,
      withStore: (kind, work, none) => this.#withStore(kind, sessionId, work, none),
      // Only preparing, which writes nothing, outside the writer's turn (R13b): bound here, so a
      // caller that gets past the type still can't store outside the gate.
      writer: {
        ask: (type, request) =>
          type === "prepare"
            ? writer.ask(type, request)
            : Promise.resolve(writerOutcome(type, undefined)),
        discard: (prepared) => writer.discard(prepared),
      },
      writerTurn: (work, none) =>
        this.#gate.run("exclusive", async () => {
          // Asked once the gate lets it in, not only before (R13b): a hand-off may have come first.
          const reason = this.#staleFor(sessionId);
          const path = this.#path;
          if (reason !== undefined || path === undefined) return none(reason ?? "no-site");
          if (this.#store?.info.readOnly === true) return none("read-only");
          // Its own token: an import a close stopped can't clear the mark of the one after it.
          const writing = {};
          this.#writing = writing;
          try {
            return await work(path, {
              ask: async (type, request) => {
                const outcome = fitted(type, request, await writer.ask(type, request));
                // What the turn stored, Undo can bring back: a clean-up keeps it while it's open.
                for (const hash of storedHashes(outcome)) this.#undoable.add(hash);
                return outcome;
              },
            });
          } finally {
            if (this.#writing === writing) this.#writing = undefined;
          }
        }),
    };
  }

  /** Why work for opening `sessionId` (any, without one) can't use the open site now, if it can't. */
  #staleFor(sessionId: string | undefined): StaleReason | undefined {
    if (this.#store === undefined) return "no-site";
    return sessionId === undefined || sessionId === this.#sessionId ? undefined : "stale-session";
  }

  /** See {@link SiteStore.withStore}: `work` with the store on the gate's `kind` side, or `none`. */
  #withStore<T>(
    kind: GateKind,
    sessionId: string | undefined,
    work: (store: ProjectStore) => T | Promise<T>,
    none: (reason: StaleReason) => T,
  ): Promise<T> {
    return this.#gate.run(kind, () => {
      // Asked once the gate lets it in, not only before (R13b): a hand-off may have come first.
      const reason = this.#staleFor(sessionId);
      const store = this.#store;
      return reason !== undefined || store === undefined ? none(reason ?? "no-site") : work(store);
    });
  }

  /**
   * Creates a site at `path` (adding `.wforge` if missing), named after the file, and opens it.
   * An existing file at `path` is replaced; the save dialog has already asked the user.
   *
   * New Site (2.14a) gives `newSite`: the site's name as typed, and `fill`, which writes its
   * pages, theme and Media into the new file before it opens, its images through the storage
   * writer, under a temporary name it is moved from only once filled: a fill that fails leaves a
   * file at `path` as it was, and the open site stays open (#1870).
   */
  async create(path: string, newSite?: NewSiteFill): Promise<ProjectResult> {
    const target = withProjectExtension(path);
    // The current site's file can't be replaced while it is open: it is closed first, and opened
    // again, as the same opening, if the new site can't be made.
    const replaced =
      this.#path !== undefined && samePath(this.#path, target)
        ? { path: this.#path, sessionId: this.#sessionId }
        : undefined;
    if (replaced !== undefined) {
      await this.close();
    }
    const name =
      newSite?.name ?? (basename(target, extname(target)).trim() || t("site.untitledName"));
    const made = await this.#newStore(target, name, newSite).then(
      (store) => ({ store }),
      (error: unknown) => ({ error }),
    );
    const result = await timeStepLater("open the session", () =>
      this.#replaceWith(target, () => {
        if ("error" in made) throw made.error;
        return made.store;
      }),
    );
    if (result.status === "failed" && replaced !== undefined) {
      await this.#replaceWith(
        replaced.path,
        () => this.#openStore(replaced.path),
        replaced.sessionId,
      );
    }
    return result;
  }

  /**
   * A new site's file at `path`, filled as New Site asked, if it did. A site New Site fills is
   * built and filled under a temporary name beside `path`, then moved over it (#1870): a file there
   * is replaced only by a whole new site, so a fill that fails (a damaged template image, a full
   * disk) or a crash leaves it as it was, and the temporary file goes.
   */
  async #newStore(path: string, name: string, newSite?: NewSiteFill): Promise<ProjectStore> {
    if (newSite === undefined) return this.#createStore(path, name);
    const staged = this.#stageStore(path, name);
    try {
      await newSite.fill({
        store: staged.store,
        ...newSiteImporter(this.#writer, staged.tempPath),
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

  /** Opens the site at `path`. */
  open(path: string): Promise<ProjectResult> {
    return this.#replaceWith(path, () => {
      const store = this.#openStore(path);
      // The storage opens newer files read-only; until the editor can show a read-only site, the
      // user gets the "update Webforge" message instead.
      if (store.info.newerFormat) {
        store.close();
        throw new ProjectFileError("newer-format", "The site comes from a newer Webforge");
      }
      // A site saved before the floor (5.53) is refused before anything can write to it; the
      // message names the release that still opens it.
      if (store.info.olderSiteFormat) {
        store.close();
        throw new ProjectFileError("older-format", "The site comes from an early Webforge");
      }
      return store;
    });
  }

  /**
   * The open site's documents as one validated site. A new site has no documents yet (`empty`):
   * the editor creates its first pages, with starter content and translated titles, and commits
   * them.
   */
  readSite(): Promise<ReadSiteResult> {
    return this.#withStore<ReadSiteResult>(
      "shared",
      undefined,
      (store) => this.#readSiteFrom(store),
      () => ({ status: "none" }),
    );
  }

  /**
   * Saves changed documents in one transaction, but only if they leave a valid site: the renderer
   * is not trusted to send a consistent one. The changes apply to the site last read or saved.
   * `sessionId`, when given, must still be the open site's once the gate lets the save in (R6).
   */
  commit(changes: readonly SiteDocumentChange[], sessionId?: string): Promise<CommitResult> {
    return this.#withStore<CommitResult>(
      "shared",
      sessionId,
      (store) => {
        // Changes always build on the stored site; read it first if the editor hasn't yet.
        if (this.#site === undefined && !store.isEmpty()) {
          if (this.#readSiteFrom(store).status !== "ok") {
            return { status: "failed", reason: "invalid" };
          }
        }
        // Only the changed documents are parsed: the rest passed when it was read or saved.
        const next = validateSiteChanges(this.#site, changes);
        if (!next.success) {
          log.error("Webforge refused changes that would break the site");
          return { status: "failed", reason: "invalid" };
        }
        this.#takeDailyVersion(store);
        this.#takeOpenReach(store);
        try {
          store.commit(changes);
        } catch (error) {
          // The file couldn't be kept as the older Webforge wrote it, so nothing was written.
          if (error instanceof KeepCopyError) {
            logFailure("Webforge could not keep the site as it was before the update", error);
            return { status: "failed", reason: "no-copy" };
          }
          return storeFailure(error, "Webforge could not save the site");
        }
        this.#site = next.data;
        // Only a commit of the site's documents sets it: it's what leaves pages behind as garbage
        // and rewrites the file. Renaming or keeping a version changes a row in place, and saving or
        // deleting one leaves its garbage for the close's collection, which VACUUMs after removing
        // it anyway.
        this.#edited = true;
        this.#tell("committed");
        return { status: "saved" };
      },
      (reason) => ({ status: "failed", reason }),
    );
  }

  /** The open site's editor state, or `null` without an open site; see `editor-state.ts`. */
  uiState(): Promise<SiteUiState | null> {
    return uiState(this.site());
  }

  /** Remembers the parts of the editor state in `change` with the open site. */
  setUiState(change: SiteUiChange, sessionId?: string): Promise<UiStateResult> {
    return setUiState(this.site(sessionId), change);
  }

  /**
   * Closes the open site, if any, once the work before it on the file is done; work that takes
   * longer than {@link CLOSE_WAIT_MS} doesn't hold it up (R13b).
   */
  close(): Promise<void> {
    return this.#gate.run("exclusive", () => this.#closeNow(), { waitMs: CLOSE_WAIT_MS });
  }

  /**
   * Closes the open site's store. Let in while the storage writer still writes (its time was up),
   * it stops the writer first: the import fails, and garbage collection removes its bytes.
   *
   * The file is cleaned up here, after the last save and with the file to itself (A1): every save
   * of a page leaves its previous JSON behind, as do undone imports and pastes, and Undo can no
   * longer bring any of it back. The storage writer does it, once this connection has closed:
   * garbage collection, and a VACUUM when enough of the file is free, which would hold the main
   * thread up for seconds on a large site (#664, ADR 0013). A read-only store (a newer format,
   * once the editor can show one) is left as it is. A failure is logged and the site still closes;
   * the next close tries again.
   */
  async #closeNow(): Promise<void> {
    if (this.#writing !== undefined) {
      await this.#writer.stop();
    }
    const store = this.#store;
    const path = this.#path;
    const edited = this.#edited;
    if (store !== undefined) this.#tell("closed");
    store?.close();
    this.#store = undefined;
    this.#path = undefined;
    this.#site = undefined;
    this.#sessionId = undefined;
    this.#undoable = new Set();
    this.#openReach = "pending";
    this.#held.clear();
    this.#edited = false;
    if (store !== undefined && path !== undefined && !store.info.readOnly) {
      await this.#cleanUp(path, edited);
    }
  }

  /**
   * Holds `manifest` (a publish's documents, read as it started, 4.5) until the returned function
   * is called: a clean-up of the open site keeps every blob it reaches, so the version saved once
   * the publish has gone live still has them. Closing the site lets go of it.
   */
  holdManifest(manifest: VersionManifest): () => void {
    this.#held.add(manifest);
    return () => {
      this.#held.delete(manifest);
    };
  }

  /**
   * Version History's Clean up (4.6): garbage collection, then a VACUUM of the open site's file
   * whenever any of it is free, on the storage writer while saves wait at the gate. Keeps what Undo
   * can bring back ({@link #undoable}) and what the held manifests reach. Ask the renderer to save
   * its last changes first. A close that can wait no longer stops it, and SQLite undoes what it had
   * done.
   */
  cleanUp(sessionId: string): Promise<CleanUpVersionsResult> {
    return this.#gate.run("exclusive", async (): Promise<CleanUpVersionsResult> => {
      // Asked once the gate lets it in, not only before (R13b): a hand-off may have come first.
      const stale = this.#staleFor(sessionId);
      const store = this.#store;
      const path = this.#path;
      if (stale !== undefined || store === undefined || path === undefined) {
        return { status: "failed", reason: stale ?? "no-site" };
      }
      if (store.info.readOnly) return { status: "failed", reason: "read-only" };
      const keep = this.#cleanUpKeep(store);
      if (keep === undefined) return { status: "failed", reason: "unknown" };
      const writing = {};
      this.#writing = writing;
      try {
        const cleaned = await this.#writer.ask("clean-up", {
          sitePath: path,
          keep: [...keep],
          vacuum: "always",
        });
        if (cleaned.status === "failed") {
          log.error("Webforge could not clean up a site file");
          if (cleaned.collected === true) noteCleanedUp(store);
          return { status: "failed", reason: "unknown" };
        }
        noteCleanedUp(store);
        return { status: "cleaned", freedBytes: cleaned.freedBytes };
      } finally {
        if (this.#writing === writing) this.#writing = undefined;
      }
    });
  }

  /**
   * What a clean-up of the open site keeps though nothing in the file names it: what Undo can
   * bring back ({@link #undoable}) and what the held manifests reach. `undefined` when that can't
   * be known, and then nothing is cleaned up. Inside the gate only.
   */
  #cleanUpKeep(store: ProjectStore): ReadonlySet<string> | undefined {
    const keep = new Set<string>();
    try {
      this.#takeOpenReach(store);
      if (this.#openReach === "lost") return undefined;
      for (const hash of this.#undoable) keep.add(hash);
      for (const manifest of this.#held) {
        for (const hash of store.blobsReachedBy(manifest)) keep.add(hash);
      }
      return keep;
    } catch (error) {
      logFailure("Webforge could not tell what a clean-up of a site must keep", error);
      return undefined;
    }
  }

  /**
   * Adds what the working copy reaches to {@link #undoable}, once an opening, before its first
   * change: the site as it opened, which Undo can go back to. Inside the gate only.
   */
  #takeOpenReach(store: ProjectStore): void {
    if (this.#openReach !== "pending") return;
    try {
      for (const hash of store.blobsReachedBy(store.readManifest())) this.#undoable.add(hash);
      this.#openReach = "taken";
    } catch (error) {
      this.#openReach = "lost";
      logFailure("Webforge could not read what a site reaches as it opened", error);
    }
  }

  /**
   * Has the storage writer clean the file at `path` up, for {@link CLEAN_UP_WAIT_MS} at most (or the
   * session's `cleanUpWaitMs`).
   */
  async #cleanUp(path: string, edited: boolean): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), this.#cleanUpWaitMs);
    });
    try {
      const cleaned = await Promise.race([
        this.#writer.ask("clean-up", { sitePath: path, ...(edited ? { edited } : {}) }),
        late,
      ]);
      if (cleaned === "late") {
        await this.#writer.stop();
        log.error("Webforge stopped the storage writer: cleaning up a site file took too long");
      } else if (cleaned.status === "failed") {
        log.error("Webforge could not clean up a site file as it closed");
      }
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The daily version, before the first change of the day is saved (F-SITE-4): looked for once a
   * day for each opening. One that can't be saved never stops the change being saved.
   */
  #takeDailyVersion(store: ProjectStore): void {
    if (this.#dailyVersion === undefined) return;
    const checked = `${this.#sessionId ?? ""} ${localDay(new Date())}`;
    if (this.#dailyChecked === checked) return;
    this.#dailyChecked = checked;
    try {
      takeDailyVersion(store, this.#dailyVersion.kept());
    } catch (error) {
      // The site's file wasn't kept from before an update, so nothing was written: the next
      // change, which tries the copy again, tries the daily version too (#1525).
      if (error instanceof KeepCopyError) this.#dailyChecked = undefined;
      if (!(error instanceof ReadOnlyProjectError)) {
        logFailure("Webforge could not save the daily version of a site", error);
      }
    }
  }

  #readSiteFrom(store: ProjectStore): ReadSiteResult {
    if (store.isEmpty()) {
      this.#site = undefined;
      return { status: "empty" };
    }
    try {
      this.#site = store.readSite();
      return { status: "ok", site: this.#site };
    } catch (error) {
      // Paths and site content stay out of the log; the code says enough.
      if (error instanceof SiteFormatError || error instanceof ProjectFileError) {
        logFailure("Webforge could not read the site", error);
        return {
          status: "failed",
          reason: error instanceof SiteFormatError ? error.code : "invalid",
        };
      }
      throw error;
    }
  }

  /**
   * Opens the store `openStore` makes in place of the open one, as opening `sessionId`. The new
   * store is opened first, outside the gate (no one else knows it yet); the swap waits for the
   * work on the old one, like closing.
   */
  async #replaceWith(
    path: string,
    openStore: () => ProjectStore,
    sessionId: string = randomUUID(),
  ): Promise<ProjectResult> {
    let store: ProjectStore;
    try {
      store = openStore();
    } catch (error) {
      return failure(error);
    }
    await this.#gate.run(
      "exclusive",
      async () => {
        await this.#closeNow();
        this.#store = store;
        this.#path = path;
        this.#sessionId = sessionId;
      },
      { waitMs: CLOSE_WAIT_MS },
    );
    // Ready for the first import, which then doesn't wait for a thread to start.
    this.#writer.warm();
    this.#tell("opened", this.#accessTo(store), path);
    return { status: "opened", project: summarise(store, path, sessionId) };
  }

  /** Reaches `store` through the gate's shared side, while it is still the open one. */
  #accessTo(store: ProjectStore): SiteStoreAccess {
    return (work) =>
      this.#gate.run("shared", () => (this.#store === store ? work(store) : undefined));
  }
}
