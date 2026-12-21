import type { ProjectStore, VersionManifest } from "@webforge/storage";
import type { CleanUpVersionsResult } from "../shared/ipc/versions.js";
import {
  type WriterJobType,
  type WriterOutcomeOf,
  type WriterRequestOf,
  writerOutcome,
} from "../shared/storage-writer-protocol.js";
import { log, logFailure } from "./log.js";
import type { StorageWriter } from "./storage-writer.js";

/**
 * `outcome`, unless it doesn't fit what was asked: a put that names a hash for each file it was
 * given, or none at all. One that names more or fewer is that job's failure, so no hash it names
 * is kept as one Undo can bring back.
 */
export function fitted<T extends WriterJobType>(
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
export function storedHashes(outcome: WriterOutcomeOf<WriterJobType>): readonly string[] {
  return outcome.status === "stored" || outcome.status === "put" ? outcome.hashes : [];
}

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

/**
 * What a clean-up of the open site keeps though nothing in its file names it now (Version
 * History's Clean up, 4.6): what Undo can bring back, and what the held manifests reach. The
 * session has one, and resets it as each site closes.
 */
export class UndoReach {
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
  /** Manifests held for later (4.5's publish), whose blobs a clean-up keeps; see {@link hold}. */
  readonly #held = new Set<VersionManifest>();

  /** Keeps `hashes` while the site is open: Undo can bring back what they name. */
  add(hashes: Iterable<string>): void {
    for (const hash of hashes) this.#undoable.add(hash);
  }

  /**
   * Holds `manifest` (a publish's documents, read as it started, 4.5) until the returned function
   * is called: a clean-up of the open site keeps every blob it reaches, so the version saved once
   * the publish has gone live still has them. Closing the site lets go of it.
   */
  hold(manifest: VersionManifest): () => void {
    this.#held.add(manifest);
    return () => {
      this.#held.delete(manifest);
    };
  }

  /**
   * What a clean-up of the open site keeps though nothing in the file names it: what Undo can
   * bring back ({@link #undoable}) and what the held manifests reach. `undefined` when that can't
   * be known, and then nothing is cleaned up. Inside the gate only.
   */
  keep(store: ProjectStore): ReadonlySet<string> | undefined {
    const keep = new Set<string>();
    try {
      this.takeOpenReach(store);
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
  takeOpenReach(store: ProjectStore): void {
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
   * Forgets the closed site's: nothing it reached is kept for the next one, and no manifest stays
   * held, though its publish never let go (`clean-up.test.ts`). The held set is cleared in place,
   * as it always was: a release {@link hold} gave reads it when called, so one that comes after
   * the close finds nothing of its own to let go of.
   */
  reset(): void {
    this.#undoable = new Set();
    this.#openReach = "pending";
    this.#held.clear();
  }
}

/**
 * Has the storage writer clean the open site's file at `path` up for Version History's Clean up
 * (4.6), keeping `keep`: garbage collection, then a VACUUM whenever any of it is free. Inside the
 * gate's exclusive side only.
 */
export async function cleanUpOpen(
  writer: StorageWriter,
  store: ProjectStore,
  path: string,
  keep: ReadonlySet<string>,
): Promise<CleanUpVersionsResult> {
  const cleaned = await writer.ask("clean-up", {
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
}

/**
 * Has the storage writer clean the file at `path` up as its site closes, for `waitMs` at most
 * ({@link CLEAN_UP_WAIT_MS}, or the session's `cleanUpWaitMs`), then stops it.
 */
export async function cleanUpOnClose(
  writer: StorageWriter,
  path: string,
  edited: boolean,
  waitMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), waitMs);
  });
  try {
    const cleaned = await Promise.race([
      writer.ask("clean-up", { sitePath: path, ...(edited ? { edited } : {}) }),
      late,
    ]);
    if (cleaned === "late") {
      await writer.stop();
      log.error("Webforge stopped the storage writer: cleaning up a site file took too long");
    } else if (cleaned.status === "failed") {
      log.error("Webforge could not clean up a site file as it closed");
    }
  } finally {
    clearTimeout(timer);
  }
}
