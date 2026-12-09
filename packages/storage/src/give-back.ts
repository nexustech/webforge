import type Database from "better-sqlite3";
import { unreferencedBlobs } from "./blob-reach.js";

/**
 * Space a file must be able to give back to the disk before it's worth it: at least this many
 * bytes, and this share of the file. VACUUM rewrites the whole file, which a sync folder then
 * uploads again (ADR 0003), so it waits until that pays. The close's VACUUM and Version History's
 * suggestion to Clean Up both go by it (#2247), so they can't drift apart.
 */
const MIN_BYTES = 4 * 1024 * 1024;
const MIN_SHARE = 0.25;

/** Whether giving `bytes` of a file of `fileBytes` back to the disk is worth it. */
export function worthGivingBack(bytes: number, fileBytes: number): boolean {
  return bytes >= MIN_BYTES && bytes >= fileBytes * MIN_SHARE;
}

/** How large `db`'s file is, and how much of it SQLite holds free, in bytes. */
export function fileSpace(db: Database.Database): {
  readonly fileBytes: number;
  readonly freeBytes: number;
} {
  const pageSize = Number(db.pragma("page_size", { simple: true }));
  return {
    fileBytes: Number(db.pragma("page_count", { simple: true })) * pageSize,
    freeBytes: Number(db.pragma("freelist_count", { simple: true })) * pageSize,
  };
}

/** What {@link reclaimableIn} finds: what Clean up would give back, and the file's size. */
export type Reclaimable = { readonly bytes: number; readonly fileBytes: number };

/**
 * What Version History's Clean up would give back to the disk from `db` that was there when the
 * site opened, keeping `keep`, and the file's size (#2247): what SQLite holds free, and the blobs
 * nothing refers to that were stored before the opening (`rowid` up to `lastBlobAtOpen`).
 *
 * This sitting's own leftovers are left out: each save writes changed pages as new blobs and leaves
 * the old ones behind, and the close gives those back by itself. Counting them, an hour's editing
 * would suggest Clean up for nothing. Together with `keep` (Undo's, which holds what the working
 * copy reached as the site opened), what's left is what was already unreferenced at the opening:
 * what a close cut short, or a machine always too slow, left behind.
 *
 * Read-only by construction: the connection refuses any write while it runs (`query_only`), and
 * gets back whatever it was set to. No transaction of its own: it runs on the store gate's shared
 * side, which the storage writer, the one other writer, never shares (R13b), as `versionSpace` does.
 */
export function reclaimableIn(
  db: Database.Database,
  keep: ReadonlySet<string>,
  lastBlobAtOpen: number,
): Reclaimable {
  const was = Number(db.pragma("query_only", { simple: true }));
  db.pragma("query_only = ON");
  try {
    const sinceOpen = new Set(
      db.prepare("SELECT hash FROM blobs WHERE rowid > ?").pluck().all(lastBlobAtOpen) as string[],
    );
    const unused = unreferencedBlobs(db, keep)
      .filter(([hash]) => !sinceOpen.has(hash))
      .reduce((sum, [, size]) => sum + size, 0);
    const { fileBytes, freeBytes } = fileSpace(db);
    return { bytes: unused + freeBytes, fileBytes };
  } finally {
    db.pragma(`query_only = ${was === 0 ? "OFF" : "ON"}`);
  }
}
