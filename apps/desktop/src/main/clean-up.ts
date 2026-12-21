import type { ProjectStore } from "@webforge/storage";
import {
  type WriterJobType,
  type WriterOutcomeOf,
  type WriterRequestOf,
  writerOutcome,
} from "../shared/storage-writer-protocol.js";
import { logFailure } from "./log.js";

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
export function noteCleanedUp(store: ProjectStore): void {
  try {
    store.noteCleanedUp();
  } catch (error) {
    logFailure("Webforge could not note where a clean-up left a site file", error);
  }
}
