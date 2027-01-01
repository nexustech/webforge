import { randomUUID } from "node:crypto";
import {
  type SiteDoc,
  type SiteDocumentChange,
  SiteFormatError,
  siteDocuments,
  validateSiteChanges,
} from "@webforge/model";
import {
  ProjectFileError,
  type ProjectStore,
  reachableBlobs,
  type StoredBlob,
  type VersionManifest,
} from "@webforge/storage";
import type { StaleReason } from "../shared/ipc/project.js";
import type { CleanUpVersionsResult } from "../shared/ipc/versions.js";
import type {
  CommitResult,
  ProjectResult,
  ProjectSummary,
  ReadSiteResult,
  SiteUiChange,
  SiteUiState,
  UiStateResult,
} from "../shared/ipc-contract.js";
import { writerOutcome } from "../shared/storage-writer-protocol.js";
import { KeepCopyError } from "./backups.js";
import {
  CLEAN_UP_WAIT_MS,
  cleanUpOnClose,
  cleanUpOpen,
  fitted,
  storedHashes,
  UndoReach,
} from "./clean-up.js";
import { dailyVersionCheck } from "./daily-version.js";
import { setUiState, uiState } from "./editor-state.js";
import { log, logFailure } from "./log.js";
import { type NewSiteToMake, newSiteStore } from "./new-site.js";
import { failure, summarise } from "./project-results.js";
import { type ProjectSessionEvents, type SiteStoreAccess, tell } from "./project-session-events.js";
import { bindToSite, type SessionSite, SITE_OPERATIONS } from "./session-site.js";
import {
  type OpenedSite,
  readAsOpened,
  type SessionStoreOptions,
  type SessionStores,
  sessionStores,
} from "./session-stores.js";
import { beforeMaking, madeFile } from "./site/made-file.js";
import type { Pictures } from "./site/pictures.js";
import { readMedia } from "./site/site-media.js";
import { PROJECT_EXTENSION, samePath, withExtension } from "./site/site-paths.js";
import { type SiteStore, saveFailure } from "./site/site-store.js";
import { listVersions, readVersionSite } from "./site/site-versions.js";
import { timeStepLater } from "./step-timings.js";
import type { StorageWriter } from "./storage-writer.js";
import { createStoreGate, type GateKind, type StoreGate } from "./store-gate.js";

/** How long closing the site waits for work on it before closing anyway (R13b). */
export const CLOSE_WAIT_MS = 5_000;

/** What a {@link ProjectSession} is made with, injectable for tests. */
export type ProjectSessionOptions = SessionStoreOptions & {
  /** Who may use the open site's file when: the main process, or the storage writer (R13b). */
  readonly gate?: StoreGate;
  /**
   * Saves the daily version before the first change of the day (F-SITE-4), keeping `kept()` of
   * Webforge's own versions; none without it, as in most tests.
   */
  readonly dailyVersion?: { readonly kept: () => number };
  /**
   * Stores imports off the main thread (R13b, ADR 0013): the storage writer thread in the app, and
   * in tests too, or the inline writer of `storage-writer.test-helper.ts` (`sessionForTest`).
   */
  readonly writer: StorageWriter;
  /** Makes added pictures a site can't use as they are into ones it can (#2861). */
  readonly pictures: Pictures;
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
  /**
   * The open site as it was read while it opened, kept for the window's first read (#3164): none
   * once that has had it, or a save has changed the file.
   */
  #asOpened: SiteDoc | undefined;
  /** This opening of the open site (R6): new each time a site is opened or created. */
  #sessionId: string | undefined;
  /** The listeners, in the order they were added; see {@link ProjectSession.listen}. */
  readonly #listeners: ProjectSessionEvents[];
  readonly #gate: StoreGate;
  readonly #stores: SessionStores;
  readonly #writer: StorageWriter;
  readonly #pictures: Pictures;
  readonly #cleanUpWaitMs: number;
  readonly #takeDailyVersion: ReturnType<typeof dailyVersionCheck> | undefined;
  /** The import the storage writer is writing to the open site's file now, holding the gate. */
  #writing: object | undefined;
  /** What a clean-up of the open site keeps for Undo and the held manifests (4.6). */
  readonly #reach = new UndoReach();
  /**
   * Whether this opening saved a change: its close may then give back space a clean-up left free,
   * since it writes the file anyway (#2247). An unedited close writes nothing (#661).
   */
  #edited = false;

  constructor(events: ProjectSessionEvents, options: ProjectSessionOptions) {
    this.#listeners = [events];
    this.#gate = options.gate ?? createStoreGate();
    this.#stores = sessionStores(options);
    this.#writer = options.writer;
    this.#pictures = options.pictures;
    this.#cleanUpWaitMs = options.cleanUpWaitMs ?? CLEAN_UP_WAIT_MS;
    this.#takeDailyVersion =
      options.dailyVersion === undefined ? undefined : dailyVersionCheck(options.dailyVersion.kept);
  }

  /**
   * Tells `events` too as sites open, are saved and close (A12): a site replaced by a hand-off
   * closes as any other.
   */
  listen(events: ProjectSessionEvents): void {
    this.#listeners.push(events);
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
      listVersions: () => listVersions(site, (store) => this.#reach.keep(store)),
      readVersionSite: async (id) => {
        const read = await readVersionSite(site, id);
        // Restored, Undo and Redo can bring its pages back, with what they name.
        if (read.status === "ok") this.#reach.add(reachableBlobs(siteDocuments(read.site)));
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
      pictures: this.#pictures,
      writerTurn: (work, none) =>
        this.#writerGate(
          sessionId,
          (_store, path) =>
            work(path, {
              ask: async (type, request) => {
                const outcome = fitted(type, request, await writer.ask(type, request));
                // What the turn stored, Undo can bring back: a clean-up keeps it while it's open.
                this.#reach.add(storedHashes(outcome));
                return outcome;
              },
            }),
          none,
        ),
    };
  }

  /**
   * Runs `work` with the open site's store and file on the gate's exclusive side, as the storage
   * writer's turn, marked as writing so a close that can wait no longer stops the writer first
   * (R13b). `none` for a session that isn't the open site's (`stale-session`), no site open
   * (`no-site`) or a site the store can't write (`read-only`). An import's turn and Clean up's
   * share it (#2746).
   */
  #writerGate<T>(
    sessionId: string | undefined,
    work: (store: ProjectStore, path: string) => Promise<T>,
    none: (reason: StaleReason | "read-only") => T,
  ): Promise<T> {
    return this.#withStore(
      "exclusive",
      sessionId,
      async (store) => {
        const path = this.#path;
        if (path === undefined) return none("no-site");
        if (store.info.readOnly) return none("read-only");
        // Its own token: an import a close stopped can't clear the mark of the one after it.
        const writing = {};
        this.#writing = writing;
        try {
          return await work(store, path);
        } finally {
          if (this.#writing === writing) this.#writing = undefined;
        }
      },
      none,
    );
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
   * Creates a site at `target`, named after the file, and opens it. An existing file at `target` is
   * replaced: where it was chosen, the person was asked about that file (`dialogs.ts`). So `target`
   * has its `.wforge` already, and one without is refused, as adding it here would name a file
   * nobody was asked about (#3208).
   *
   * New Site (2.14a), a site's ZIP and a version opened as a new site give `newSite`: its `build`
   * has a thread build the whole file, named as they say, with its pages, theme and Media, off the
   * main thread, before it opens (#2614, #2751). The file is made under a temporary name it is
   * moved from only once whole: one that fails leaves a file at `target` as it was, and the open site
   * stays open (#1870). One put in place that then won't open is removed, unless it replaced
   * another, and the failure says so ({@link beforeMaking}, #3162).
   *
   * The open site goes on being edited while the file is built, so what was typed meanwhile is
   * saved before the new site takes its place (`beforeOpen`), and only once the new one has been
   * read, which holds main (#3164). `canceled` when it can't be and the
   * person kept working, naming the new site's file, which stays. Not when the new site replaces
   * the open one's own file: that site has gone.
   */
  async create(target: string, newSite?: NewSiteToMake): Promise<ProjectResult> {
    if (withExtension(target, PROJECT_EXTENSION) !== target) {
      throw new Error("A new site's path must end with its extension");
    }
    // The current site's file can't be replaced while it is open: it is closed first, and opened
    // again, as the same opening, if the new site can't be made.
    const replaced =
      this.#path !== undefined && samePath(this.#path, target)
        ? { path: this.#path, sessionId: this.#sessionId }
        : undefined;
    if (replaced !== undefined) {
      await this.close();
    }
    const making = beforeMaking(target);
    const made = await newSiteStore(this.#stores, this.#writer, target, newSite, making.placed)
      .then(readAsOpened)
      .catch((error: unknown) => ({ error }));
    if ("store" in made && replaced === undefined && newSite !== undefined) {
      const answer = await newSite.beforeOpen().catch((error: unknown) => {
        made.store.close();
        throw error;
      });
      if (answer === "stay") {
        made.store.close();
        // Its file stays, whole, and may have replaced one as agreed: the person is told where.
        return { status: "canceled", made: madeFile(target) };
      }
    }
    if ("store" in made) {
      return timeStepLater("open the session", () => this.#swapFor(target, made));
    }
    failure(made.error);
    const failed = making.failed();
    if (replaced !== undefined) {
      await this.#replaceWith(
        replaced.path,
        () => this.#stores.openStore(replaced.path),
        replaced.sessionId,
      );
    }
    return failed;
  }

  /**
   * Opens the site at `path`, once it has been read: one this version can't read isn't opened, so
   * its file is left alone and nothing backs it up (#3164). The open site stays open then.
   */
  open(path: string): Promise<ProjectResult> {
    return this.#replaceWith(path, () => {
      const store = this.#stores.openStore(path);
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
   * them. The first read after an opening gives what was read as it opened.
   */
  readSite(): Promise<ReadSiteResult> {
    return this.#withStore<ReadSiteResult>(
      "shared",
      undefined,
      (store) => {
        const site = this.#asOpened;
        this.#asOpened = undefined;
        return site === undefined ? this.#readSiteFrom(store) : { status: "ok", site };
      },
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
        // Changes build on the stored site, read as it opened: none yet for a new, empty one. Only
        // the changed documents are parsed: the rest passed when it was read or saved.
        const next = validateSiteChanges(this.#site, changes);
        if (!next.success) {
          log.error("Webforge refused changes that would break the site");
          return { status: "failed", reason: "invalid" };
        }
        this.#takeDailyVersion?.(store, this.#sessionId);
        this.#reach.takeOpenReach(store);
        try {
          store.commit(changes);
        } catch (error) {
          // The file couldn't be kept as the older Webforge wrote it, so nothing was written.
          if (error instanceof KeepCopyError) {
            logFailure("Webforge could not keep the site as it was before the update", error);
            return { status: "failed", reason: "no-copy" };
          }
          return saveFailure(error, "Webforge could not save the site");
        }
        this.#site = next.data;
        this.#asOpened = undefined;
        // Only a commit of the site's documents sets it: it's what leaves pages behind as garbage
        // and rewrites the file. Renaming or keeping a version changes a row in place, and saving or
        // deleting one leaves its garbage for the close's collection, which VACUUMs after removing
        // it anyway.
        this.#edited = true;
        tell(this.#listeners, "committed");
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
   * Closes the opening `sessionId`, whose contents couldn't be read (#3162): never a site opened in
   * its place while this waited its turn. Its file is left as it is: a clean-up deletes what no
   * document names, and nobody can tell what a damaged one names.
   */
  closeUnread(sessionId: string): Promise<void> {
    return this.#gate.run(
      "exclusive",
      async () => {
        if (this.#sessionId === sessionId) await this.#closeNow({ cleanUp: false });
      },
      { waitMs: CLOSE_WAIT_MS },
    );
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
  async #closeNow({ cleanUp = true }: { readonly cleanUp?: boolean } = {}): Promise<void> {
    await this.#stopWriting();
    const store = this.#store;
    const path = this.#path;
    const edited = this.#edited;
    if (store !== undefined) tell(this.#listeners, "closed");
    store?.close();
    this.#store = undefined;
    this.#path = undefined;
    this.#site = undefined;
    this.#asOpened = undefined;
    this.#sessionId = undefined;
    this.#reach.reset();
    this.#edited = false;
    if (cleanUp && store !== undefined && path !== undefined && !store.info.readOnly) {
      await cleanUpOnClose(this.#writer, path, edited, this.#cleanUpWaitMs);
    }
  }

  /** Stops the storage writer if it still writes to the open site's file, its time up. */
  async #stopWriting(): Promise<void> {
    if (this.#writing !== undefined) await this.#writer.stop();
  }

  /** Holds a publish's documents for Clean up until it lets go: see {@link UndoReach.hold}. */
  holdManifest(manifest: VersionManifest): () => void {
    return this.#reach.hold(manifest);
  }

  /**
   * Version History's Clean up (4.6): garbage collection, then a VACUUM of the open site's file
   * whenever any of it is free, on the storage writer while saves wait at the gate. Keeps what Undo
   * can bring back ({@link UndoReach}) and what the held manifests reach. Ask the renderer to save
   * its last changes first. A close that can wait no longer stops it, and SQLite undoes what it had
   * done.
   */
  cleanUp(sessionId: string): Promise<CleanUpVersionsResult> {
    return this.#writerGate<CleanUpVersionsResult>(
      sessionId,
      async (store, path) => {
        // What Undo can bring back, asked only once the gate has let Clean up through.
        const keep = this.#reach.keep(store);
        if (keep === undefined) return { status: "failed", reason: "unknown" };
        return cleanUpOpen(this.#writer, store, path, keep);
      },
      (reason) => ({ status: "failed", reason }),
    );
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
          reason:
            error instanceof SiteFormatError
              ? error.code
              : error.code === "corrupt"
                ? "damaged"
                : "invalid",
        };
      }
      throw error;
    }
  }

  /**
   * Opens the store `openStore` makes in place of the open one, as opening `sessionId`. The new
   * store is opened and read first, outside the gate (no one else knows it yet). One of the open
   * site's own file is read only once the work on that has ended, or it would miss a save that was
   * on its way (#3164): see {@link #swapFor}.
   */
  async #replaceWith(
    path: string,
    openStore: () => ProjectStore,
    sessionId?: string,
  ): Promise<ProjectResult> {
    let opened: OpenedSite | ProjectStore;
    try {
      const store = openStore();
      opened = this.#isOpenSite(store, path) ? store : readAsOpened(store);
    } catch (error) {
      return failure(error);
    }
    return this.#swapFor(path, opened, sessionId);
  }

  /** Whether `store`, opened at `path`, may be of the open site's own file, by another path too. */
  #isOpenSite(store: ProjectStore, path: string): boolean {
    return (
      this.#store !== undefined &&
      this.#path !== undefined &&
      (samePath(this.#path, path) || this.#store.info.projectId === store.info.projectId)
    );
  }

  /**
   * Puts `opened`, the site at `path`, in place of the open one, once the work on that has ended,
   * like closing. A store not read yet is read then, before the open site closes: one that can't be
   * read leaves the open site open.
   */
  async #swapFor(
    path: string,
    opened: OpenedSite | ProjectStore,
    sessionId: string = randomUUID(),
  ): Promise<ProjectResult> {
    const next = await this.#gate.run(
      "exclusive",
      async () => {
        let site: OpenedSite;
        try {
          if ("site" in opened) {
            site = opened;
          } else {
            await this.#stopWriting();
            site = readAsOpened(opened);
          }
        } catch (error) {
          // Not read, if the writer couldn't be stopped; closing it twice does nothing.
          if (!("site" in opened)) opened.close();
          return failure(error);
        }
        await this.#closeNow();
        this.#store = site.store;
        this.#path = path;
        this.#site = site.site;
        this.#asOpened = site.site;
        this.#sessionId = sessionId;
        return site;
      },
      { waitMs: CLOSE_WAIT_MS },
    );
    if ("status" in next) return next;
    // Ready for the first import, which then doesn't wait for a thread to start.
    this.#writer.warm();
    tell(this.#listeners, "opened", this.#accessTo(next.store), path);
    return { status: "opened", project: summarise(next.store, path, sessionId) };
  }

  /** Reaches `store` through the gate's shared side, while it is still the open one. */
  #accessTo(store: ProjectStore): SiteStoreAccess {
    return (work) =>
      this.#gate.run("shared", () => (this.#store === store ? work(store) : undefined));
  }
}
