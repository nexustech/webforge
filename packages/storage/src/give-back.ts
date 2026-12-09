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
 * What Version History's Clean up would give back to the disk from `db`, keeping `keep`, and the
 * file's size (#2247): the blobs nothing refers to, and what SQLite holds free. A dry run, read-only
 * by construction: one read transaction, on a connection that refuses any write while it runs
 * (`query_only`). Not a write, so not `ProjectStore`'s write helper's (#295).
 */
export function reclaimableIn(db: Database.Database, keep: ReadonlySet<string>): Reclaimable {
  db.pragma("query_only = ON");
  try {
    return db.transaction((): Reclaimable => {
      const unused = unreferencedBlobs(db, keep).reduce((sum, [, size]) => sum + size, 0);
      const { fileBytes, freeBytes } = fileSpace(db);
      return { bytes: unused + freeBytes, fileBytes };
    })();
  } finally {
    db.pragma("query_only = OFF");
  }
}
