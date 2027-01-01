import Database from "better-sqlite3";

// For tests only, at @webforge/storage/testing (#2614): dependency-cruiser's
// `storage-testing-only-in-tests` keeps it out of the app. Storage's tests and New Site's both
// compare a file the storage writer built with one made the old way, row for row.

/**
 * Every row of every table of the site's file at `path`, with its content fingerprint and
 * application id: all but a new file's random id and the time it was made, which differ between
 * any two files.
 */
export function fileRows(path: string) {
  const db = new Database(path, { readonly: true });
  try {
    const rows = (sql: string) => db.prepare(sql).raw().all();
    return {
      blobs: rows("SELECT hash, mime, size, data FROM blobs ORDER BY rowid"),
      assets: rows("SELECT * FROM assets ORDER BY media_id"),
      documents: rows("SELECT id, kind, blob_hash FROM documents ORDER BY id"),
      versions: rows("SELECT * FROM versions"),
      meta: rows(
        "SELECT key, value FROM meta WHERE key NOT IN ('project_id', 'created_at') ORDER BY key",
      ),
      stamp: db.pragma("user_version", { simple: true }),
      applicationId: db.pragma("application_id", { simple: true }),
    };
  } finally {
    db.close();
  }
}

/**
 * Runs `hold` while the site's file at `path` is locked for reading, as it is while a statement
 * still reads it: a transaction that has read keeps its lock until it ends (#2751).
 */
export function whileReading(path: string, hold: () => void): void {
  const db = new Database(path, { readonly: true });
  try {
    db.exec("BEGIN");
    db.prepare("SELECT count(*) FROM documents").get();
    hold();
  } finally {
    db.close();
  }
}

/** Whether another connection holds the site's file at `path`, so nothing could be saved to it now. */
export function isHeld(path: string): boolean {
  const db = new Database(path, { timeout: 0 });
  try {
    db.exec("BEGIN EXCLUSIVE; ROLLBACK");
    return false;
  } catch (error) {
    if (error instanceof Database.SqliteError && error.code === "SQLITE_BUSY") return true;
    throw error;
  } finally {
    db.close();
  }
}
