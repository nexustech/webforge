import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import type { NewAsset } from "./store-types.js";

/**
 * Hardens a connection before anything is read from a possibly untrusted file
 * ([Defense against the dark arts](https://www.sqlite.org/security.html)). better-sqlite3 already
 * turns on `SQLITE_DBCONFIG_DEFENSIVE`, which blocks `writable_schema`, `journal_mode=OFF` and
 * other ways to corrupt the file from SQL.
 */
export function hardenConnection(db: Database.Database): void {
  // Functions with side effects may not run from views or triggers stored in the file.
  db.pragma("trusted_schema = OFF");
  // Catch malformed b-tree cells early instead of reading past them.
  db.pragma("cell_size_check = ON");
  // Never memory-map the file: an I/O error would then crash the process instead of failing a call.
  db.pragma("mmap_size = 0");
  // A document or asset can't name a blob the file doesn't have. better-sqlite3 turns this on by
  // default; set here so a change of default can't turn it off (R14, a test checks).
  db.pragma("foreign_keys = ON");
}

/**
 * Settings for every write. The rollback journal (`DELETE`) leaves no side files once a commit
 * has finished, so copying the `.wforge` alone (cloud sync, e-mail, USB stick) always gets every
 * committed change; WAL would leave recent commits in a `-wal` file (ADR 0003). `FULL` syncs the
 * journal and the database before a commit returns, so a returned commit survives a crash. The one
 * exception is a new file while `createProjectFile` builds it, which nothing else has opened
 * (#1625, ADR 0003).
 */
export function configureWrites(db: Database.Database): void {
  db.pragma("journal_mode = DELETE");
  db.pragma("synchronous = FULL");
}

/**
 * Opens a connection to the project file at `path`, hardened before anything is read. Every
 * connection to a project opens here: the store's, a backup's, the storage writer's (R13b, ADR
 * 0013), so none is opened with other settings. One that writes then gets {@link configureWrites}.
 * `create` makes a new file, for a project being created.
 */
export function connect(
  path: string,
  options: { readonly readOnly?: boolean; readonly create?: boolean } = {},
): Database.Database {
  const db = new Database(path, {
    fileMustExist: options.create !== true,
    readonly: options.readOnly === true,
  });
  try {
    hardenConnection(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** The SHA-256 of `data`, as blobs are named. */
export function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Records a Media item's asset: the blob of its original bytes and its facts. */
export const UPSERT_ASSET = `INSERT INTO assets (media_id, blob_hash, mime, width, height, original_name)
    VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT (media_id) DO UPDATE SET blob_hash = excluded.blob_hash,
    mime = excluded.mime, width = excluded.width, height = excluded.height,
    original_name = excluded.original_name`;

/** Stores `data` under its hash unless a blob has it already. */
export const INSERT_BLOB =
  "INSERT OR IGNORE INTO blobs (hash, mime, size, data) VALUES (?, ?, ?, ?)";

/**
 * {@link UPSERT_ASSET}'s parameters for `asset`, naming the blob `hash` (#1992): `ProjectStore` and
 * `SiteFileWriter` each run it on a statement of their own.
 */
export const assetRow = (asset: Omit<NewAsset, "data">, hash: string) =>
  [
    asset.mediaId,
    hash,
    asset.mime,
    asset.width ?? null,
    asset.height ?? null,
    asset.originalName,
  ] as const;

/** {@link INSERT_BLOB}'s parameters for `data`, stored under `hash` as `mime` (#1992). */
export const blobRow = (hash: string, mime: string, data: Uint8Array) =>
  [hash, mime, data.byteLength, data] as const;

/**
 * Stores imported files' original bytes, unmodified (X2), and records each as a Media item's
 * asset, in the order given, inside the caller's transaction. Gives the bytes' hashes: each file's
 * `hash`, when the caller has it already. `SiteFileWriter.putAll` stores imports with it, and
 * `buildSiteFile` a new site's images, so both store them alike (#1852, #2614).
 */
export function insertAssets(
  db: Database.Database,
  assets: readonly { readonly asset: NewAsset; readonly hash?: string }[],
): string[] {
  const blob = db.prepare(INSERT_BLOB);
  const record = db.prepare(UPSERT_ASSET);
  return assets.map(({ asset, hash = sha256(asset.data) }) => {
    blob.run(...blobRow(hash, asset.mime, asset.data));
    record.run(...assetRow(asset, hash));
    return hash;
  });
}

/** A document's blob's type: its content as JSON text. */
export const JSON_MIME = "application/json";

/** Records a working-copy document: its id, its kind and the blob of its JSON (#2614). */
export const UPSERT_DOCUMENT = `INSERT INTO documents (id, kind, blob_hash) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, blob_hash = excluded.blob_hash`;

/**
 * A document's content as the bytes of its blob: its JSON, in UTF-8. `ProjectStore` commits and
 * `buildSiteFile` builds with it, so a new site's documents are stored as a saved site's are
 * (#2614). Throws when the content has no JSON (`undefined`, a function).
 */
export function documentBytes(id: string, content: unknown): Uint8Array {
  const json = JSON.stringify(content);
  if (json === undefined) {
    throw new TypeError(`Document "${id}" has no JSON content`);
  }
  return Buffer.from(json, "utf8");
}
