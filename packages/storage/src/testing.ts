import Database from "better-sqlite3";

// For tests only, at @webforge/storage/testing (#2614): dependency-cruiser's
// `storage-testing-only-in-tests` keeps it out of the app. Storage's tests and New Site's both
// compare a file the storage writer built with one made the old way, row for row.

/**
 * Damages the pages in the site's file at `path`, as a bad disk can (#3162): the file still
 * opens, as opening checks its tables and the site's own document, not what each page says.
 */
export function damagePages(path: string): void {
  const db = new Database(path);
  try {
    db.prepare(
      "UPDATE blobs SET data = zeroblob(length(data)) WHERE hash IN (SELECT blob_hash FROM documents WHERE kind = 'page')",
    ).run();
  } finally {
    db.close();
  }
}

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
