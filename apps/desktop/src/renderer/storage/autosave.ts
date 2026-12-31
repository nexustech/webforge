import type { ReadonlyStore } from "@webforge/history";
import { changedDocuments, type SiteDoc, type SiteDocumentChange } from "@webforge/model";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { CommitFailure } from "../../shared/ipc/project.js";
import type { CommitResult } from "../../shared/ipc-contract.js";
import { reportFailure } from "../log.js";

/**
 * What the title bar shows (P2): `saved` once every change is in the file, `unsaved` while a save
 * is due, `saving` during one, `error` while the latest changes aren't saved as a save failed: what
 * happens next depends on why ({@link AFTER_FAILURE}).
 */
export type SaveStatus = "saved" | "unsaved" | "saving" | "error";

/**
 * The save status, and why the last save failed while it's `error` (#1525: a copy not kept). It
 * stays `error` for as long as the changes are unsaved, after a flush that sends nothing too: a
 * flush that settles doesn't mean "saved" (#2468).
 */
export type AutosaveState = {
  readonly status: SaveStatus;
  readonly failure?: CommitFailure | undefined;
};

/**
 * What autosave does after each refusal (#2468):
 * - `retry`: sends the same changes again with the next change, blur or Ctrl/Cmd+S, as it may work.
 * - `stop`: sends nothing more, as no save can work until the site is opened again.
 * - `change`: main would refuse the same site again, so only a changed one is sent.
 */
const AFTER_FAILURE = {
  unknown: "retry",
  "no-copy": "retry",
  // Closed so a new site could replace its file: the same opening comes back if that one can't be
  // made (`ProjectSession.create`), and saves work again.
  "no-site": "retry",
  // Another site has replaced this one in the window (a hand-off, R6).
  "stale-session": "stop",
  // SQLite goes on refusing a file that was protected as it was opened, whatever is done to it.
  "read-only": "stop",
  // An Undo makes the site valid again.
  invalid: "change",
} as const satisfies Record<CommitFailure, "retry" | "stop" | "change">;

/** Timers, injectable so tests can use fake ones. */
type Timers = {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

/** Options of {@link createAutosave}. */
export type AutosaveOptions = {
  /** The history's document store; autosave only reads it, so undo is never affected. */
  readonly document: ReadonlyStore<SiteDoc>;
  /**
   * The site as the file holds it, or `undefined` for a new, empty site: then the first save
   * writes every document.
   */
  readonly saved: SiteDoc | undefined;
  /** Saves changed documents (`window.webforge.project.commit`). */
  readonly commit: (changes: readonly SiteDocumentChange[]) => Promise<CommitResult>;
  /** Pause after the last change before saving (P2: about 2 s). */
  readonly idleMs?: number;
  /** Longest time a change waits while editing continues (P2: 30 s). */
  readonly maxWaitMs?: number;
  readonly timers?: Timers;
};

/** A running autosave for one open site. */
export type Autosave = {
  readonly status: StoreApi<AutosaveState>;
  /**
   * Saves now (blur, page switch, close, Ctrl/Cmd+S); resolves once the file has every change, or
   * the save has failed, or none was sent as it would be refused: `status` says which.
   */
  flush(): Promise<void>;
  /** Stops listening and cancels pending saves; does not save. */
  dispose(): void;
};

// e2e/app/save-status.ts copies IDLE_MS, to tell a Ctrl/Cmd+S or a close's save from the idle
// one, and autosave.spec.ts' kill test needs MAX_WAIT_MS well over 10 s, to tell the idle save
// from this fallback (#2414).
const IDLE_MS = 2_000;
const MAX_WAIT_MS = 30_000;
/**
 * The pause instead of {@link IDLE_MS} while main refuses the site as invalid (#2468): its message
 * says to undo until it's saved, so the answer to each Undo has to come before the next.
 */
const RECHECK_MS = 300;

/**
 * Saves the site periodically (P2, F-SITE-3): about 2 s after editing pauses, and at least every
 * 30 s while it continues. Only documents whose objects changed are written: the history keeps
 * unchanged parts of the tree as the same objects, so the diff is found by reference
 * (`changedDocuments`). Saving never touches the history, so undo is unaffected.
 */
export function createAutosave(options: AutosaveOptions): Autosave {
  const timers: Timers = options.timers ?? {
    setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  const idleMs = options.idleMs ?? IDLE_MS;
  const maxWaitMs = options.maxWaitMs ?? MAX_WAIT_MS;
  let saved = options.saved;
  const initialStatus: SaveStatus = saved === options.document.getState() ? "saved" : "unsaved";
  const status = createStore<AutosaveState>()(() => ({ status: initialStatus }));
  let idleTimer: unknown;
  let maxTimer: unknown;
  /** The save in progress; saves run one after another so they never race in the file. */
  let running: Promise<void> | undefined;
  let disposed = false;
  /** The site main refused as invalid, until one is saved: it isn't sent again as it is. */
  let refused: SiteDoc | undefined;

  const clearTimers = () => {
    if (idleTimer !== undefined) timers.clearTimeout(idleTimer);
    if (maxTimer !== undefined) timers.clearTimeout(maxTimer);
    idleTimer = undefined;
    maxTimer = undefined;
  };

  const schedule = () => {
    if (idleTimer !== undefined) timers.clearTimeout(idleTimer);
    idleTimer = timers.setTimeout(() => void flush(), refused === undefined ? idleMs : RECHECK_MS);
    maxTimer ??= timers.setTimeout(() => void flush(), maxWaitMs);
  };

  async function saveOnce(): Promise<void> {
    clearTimers();
    const next = options.document.getState();
    const changes = changedDocuments(saved, next);
    if (changes.length === 0) {
      saved = next;
      refused = undefined;
      status.setState({ status: "saved", failure: undefined });
      return;
    }
    // While an invalid site is checked again, it's still "Not saved": "Saving…" and back at every
    // edit would close its message and be read out each time.
    if (refused === undefined) status.setState({ status: "saving", failure: undefined });
    let result: CommitResult;
    try {
      result = await options.commit(changes);
    } catch (error) {
      // said: storage.saveFailed
      reportFailure("autosave.commit", error);
      result = { status: "failed", reason: "unknown" };
    }
    if (disposed) {
      return;
    }
    const failure = result.status === "failed" ? result.reason : undefined;
    const after = failure === undefined ? undefined : AFTER_FAILURE[failure];
    if (after === "stop") {
      // The title bar goes on saying these changes weren't saved, not "Saving…" for good (#2447).
      status.setState({ status: "error", failure });
      disposed = true;
      clearTimers();
      unsubscribe();
      return;
    }
    refused = after === "change" ? next : undefined;
    if (failure === undefined) {
      saved = next;
    }
    // Edited while saving: those changes get their own save.
    const edited = options.document.getState() !== next;
    status.setState({
      status: failure !== undefined ? "error" : edited ? "unsaved" : "saved",
      failure,
    });
    if (edited) schedule();
  }

  async function flush(): Promise<void> {
    if (disposed) {
      return;
    }
    // Wait for a save in progress, then save what changed since it started.
    while (running !== undefined) {
      await running;
    }
    // Disposed while it waited, or the save it waited for was refused (#2447): another would be
    // refused too, and would say "Saving…" for good.
    if (disposed) {
      return;
    }
    if (saved === options.document.getState() && status.getState().status === "saved") {
      clearTimers();
      return;
    }
    if (refused !== undefined && refused === options.document.getState()) {
      return;
    }
    running = saveOnce().finally(() => {
      running = undefined;
    });
    await running;
  }

  const unsubscribe = options.document.subscribe((next) => {
    if (next !== saved) {
      if (status.getState().status !== "saving") {
        status.setState({ status: status.getState().status === "error" ? "error" : "unsaved" });
      }
      schedule();
    } else if (running === undefined && status.getState().status === "error") {
      // A drag cancelled after its save failed: the very site the file holds, so nothing is unsaved.
      refused = undefined;
      status.setState({ status: "saved", failure: undefined });
    }
  });
  if (initialStatus === "unsaved") {
    // A new site: write its first documents straight away.
    void flush();
  }

  return {
    status,
    flush,
    dispose() {
      disposed = true;
      clearTimers();
      unsubscribe();
    },
  };
}
