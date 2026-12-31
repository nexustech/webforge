import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { type SiteDoc, siteDocuments } from "@webforge/model";
import type Database from "better-sqlite3";
import {
  blobRow,
  connect,
  documentBytes,
  INSERT_BLOB,
  insertAssets,
  JSON_MIME,
  UPSERT_DOCUMENT,
} from "./connection.js";
import { stampContent } from "./content-check.js";
import { StoreWriteError } from "./errors.js";
import { type FileIdentity, fileIdentity } from "./file-identity.js";
import { sha256 } from "./hash.js";
import { APPLICATION_ID, FORMAT_VERSION, SCHEMA } from "./schema.js";
import type { CreateStepTimer, NewAsset } from "./store-types.js";

/** Each step run as it is, untimed. */
export const untimed: CreateStepTimer = (_step, run) => run();

/** A temporary name beside `path`, hidden, for a file written there before it's renamed into place. */
const tempPathFor = (path: string) => join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);

/**
 * Writes `path` with `write`, under a temporary name beside it renamed into place once written, so
 * `path` never holds half a file: a backup (`ProjectStore.backupTo`), and the copy from before an
 * update, saved where the person chooses (#2468).
 */
export async function writeInPlace(
  path: string,
  write: (tempPath: string) => Promise<unknown>,
): Promise<void> {
  const tempPath = tempPathFor(path);
  try {
    await write(tempPath);
    renameSync(tempPath, path);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

/**
 * The hidden files a create left beside `path` when it stopped before its rename (a crash, the
 * power going): `.<name>.<uuid>.tmp`, as {@link tempPathFor} names them, and the journal a fill of
 * one may have left beside it (`.tmp-journal`, #1870). Only `path`'s own: another site's in the
 * same folder has another name. Nothing opens them.
 */
function leftoversOf(path: string): string[] {
  const prefix = `.${basename(path)}.`;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp(-journal)?$/;
  try {
    return readdirSync(dirname(path))
      .filter((name) => name.startsWith(prefix) && uuid.test(name.slice(prefix.length)))
      .map((name) => join(dirname(path), name));
  } catch {
    return [];
  }
}

/** Flushes `path`'s bytes to the disk. */
function flushFile(path: string): void {
  const fd = openSync(path, "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * Flushes the folder `path` is in, so a rename into it survives a crash. Not on Windows, which
 * can't open a folder to flush it. Best effort: some folders can't be flushed (a network drive),
 * and by then the file is whole and in place, so making it hasn't failed.
 */
function flushFolderOf(path: string): void {
  if (process.platform === "win32") return;
  try {
    const fd = openSync(dirname(path), "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // The rename stands; only its flush to the disk is left to the system.
  }
}

/**
 * What {@link buildSiteFile} fills a New Site file with (#2614): the template's images, as their
 * Media items' assets, each with the hash its bytes have when the caller has it already, and the
 * site.
 */
export type NewSiteContent = {
  readonly assets: readonly { readonly asset: NewAsset; readonly hash?: string }[];
  readonly site: SiteDoc;
};

/**
 * Builds a new project named `name` at `tempPath`, with one flush (#1625): empty, or filled with
 * `content` (#2614, ADR 0029). Nothing opens the temporary file but this, and a failure deletes
 * it, so while it's built it needs neither a journal nor a flush on every write (ADR 0003's one
 * exception): on Windows runners, those flushes and their journals now and then took seconds. In
 * this order:
 * 1. built in one transaction, with `journal_mode = OFF` and `synchronous = OFF` on this
 *    connection only: the tables and metadata ("make the file"), then any images ("store the
 *    images") and the site's documents ("save the site"), and the content fingerprint;
 * 2. the connection closed;
 * 3. the file flushed (`fsyncSync`): from here, its bytes are on the disk.
 *
 * Neither setting is stored in the file: the next connection to it writes with `configureWrites`'
 * `DELETE` and `FULL`, as every connection does.
 */
function buildProjectFile(
  tempPath: string,
  name: string,
  timed: CreateStepTimer,
  content?: NewSiteContent,
): void {
  // Held here, not returned from the step, so it's closed however the step ends: a timer that
  // throws once it has run would otherwise leave it open, and the file couldn't be deleted.
  const file: { db?: Database.Database } = {};
  try {
    timed("make the file", () => {
      const db = connect(tempPath, { create: true });
      file.db = db;
      // Not `configureWrites`: no journal, and no flush until the whole file is written.
      db.pragma("journal_mode = OFF");
      db.pragma("synchronous = OFF");
      db.exec("BEGIN");
      db.pragma(`application_id = ${APPLICATION_ID}`);
      for (const statement of SCHEMA) {
        db.exec(statement);
      }
      const insert = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)");
      const meta = {
        format_version: String(FORMAT_VERSION),
        project_id: randomUUID(),
        name: name,
        created_at: new Date().toISOString(),
      };
      for (const [key, value] of Object.entries(meta)) {
        insert.run(key, value);
      }
      if (content === undefined) finish(db);
    });
    const { db } = file;
    if (content !== undefined && db !== undefined) {
      // The images' blobs before the documents', as they always were (#1852).
      timed("store the images", () => insertAssets(db, content.assets));
      timed("save the site", () => {
        insertDocuments(db, content.site);
        finish(db);
      });
    }
  } finally {
    file.db?.close();
  }
  timed("flush the new file", () => flushFile(tempPath));
}

/** Records the content fingerprint of what the build wrote (#295), and commits it. */
function finish(db: Database.Database): void {
  stampContent(db);
  db.exec("COMMIT");
}

/** Stores the site's documents as `ProjectStore.saveSite` commits them to a new file. */
function insertDocuments(db: Database.Database, site: SiteDoc): void {
  const blob = db.prepare(INSERT_BLOB);
  const document = db.prepare(UPSERT_DOCUMENT);
  for (const { id, kind, content } of siteDocuments(site)) {
    const data = documentBytes(id, content);
    const hash = sha256(data);
    blob.run(...blobRow(hash, JSON_MIME, data));
    document.run(id, kind, hash);
  }
}

/**
 * Renames the finished file at `tempPath` over `path`, the one moment a file there is replaced, and
 * on macOS and Linux flushes its folder, so the rename is kept too. Every connection to it must be
 * closed: a journal left beside it would be named for the temporary file, and no longer match its
 * database once it's moved (#1870), so one there fails the move, which leaves `path` as it was.
 *
 * Answers the file's identity, for whoever may have to remove it: taken before the rename, so no
 * other file put at `path` since can be taken for it (#3162).
 */
function moveIntoPlace(tempPath: string, path: string, timed: CreateStepTimer): FileIdentity {
  if (existsSync(`${tempPath}-journal`)) {
    throw new StoreWriteError(
      "unfinished-file",
      "The new site's file still has a journal: it isn't finished",
    );
  }
  const identity = fileIdentity(tempPath);
  timed("move into place", () => {
    renameSync(tempPath, path);
    flushFolderOf(path);
  });
  return identity;
}

/** Deletes the unfinished file at `tempPath`, and any journal beside it. */
function discardFile(tempPath: string): void {
  rmSync(tempPath, { force: true });
  rmSync(`${tempPath}-journal`, { force: true });
}

/**
 * Writes a new, empty project named `name` at `path`, replacing any file there (#986, out of
 * `ProjectStore.create`). It's built under a temporary name next to `path` with one flush
 * ({@link buildProjectFile}) and renamed into place, so a crash never leaves a half-created
 * project. A file a create left behind (stopped before its rename) is deleted by the next create
 * of the same site.
 */
export function createProjectFile(
  path: string,
  name: string,
  timed: CreateStepTimer = untimed,
): FileIdentity {
  const { place, discard } = stageProjectFile(path, name, timed);
  try {
    return place();
  } catch (error) {
    discard();
    throw error;
  }
}

/** A new project built under a temporary name beside where it goes: {@link stageProjectFile}. */
export type StagedFile = {
  /** Where it is until it's placed. */
  readonly tempPath: string;
  /** Renames it over the path it's for ({@link moveIntoPlace}): every connection closed first. */
  readonly place: () => FileIdentity;
  /** Deletes it, and any journal beside it, leaving the path it was for as it was. */
  readonly discard: () => void;
};

/**
 * Builds a new, empty project named `name` beside `path`, under a temporary name, to be filled and
 * then placed (#1870): a file at `path` is replaced only once the new one is whole, so a fill that
 * fails (a damaged template image, a full disk) or a crash leaves it as it was. First deletes what
 * an earlier create of the same site left ({@link leftoversOf}).
 */
export function stageProjectFile(
  path: string,
  name: string,
  timed: CreateStepTimer = untimed,
): StagedFile {
  const tempPath = builtBeside(path, name, timed);
  return {
    tempPath,
    place: () => moveIntoPlace(tempPath, path, timed),
    discard: () => discardFile(tempPath),
  };
}

/**
 * Builds the new project named `name` beside `path`, under a temporary name, and gives that name:
 * empty, or filled with `content`. First deletes what an earlier create of the same site left
 * ({@link leftoversOf}). A failed build deletes its file.
 */
function builtBeside(
  path: string,
  name: string,
  timed: CreateStepTimer,
  content?: NewSiteContent,
): string {
  for (const leftover of leftoversOf(path)) {
    rmSync(leftover, { force: true });
  }
  const tempPath = tempPathFor(path);
  try {
    buildProjectFile(tempPath, name, timed, content);
  } catch (error) {
    // With no journal, a failed build can't be rolled back: the whole file goes.
    discardFile(tempPath);
    throw error;
  }
  return tempPath;
}

/**
 * Writes a New Site file named `name` at `path`, whole: its tables, the template's images and the
 * site's documents in one transaction, with no journal and one flush, then renamed over `path`
 * (#2614, ADR 0029). The storage writer runs it, off the main thread, while nothing has the file
 * open. A file at `path` is replaced only by a whole new site: a build that fails, or a crash,
 * leaves it as it was, and the temporary file goes (or, after a crash, goes with the next create
 * of the same site). The made file holds what staging it, storing its images with the writer's
 * `store-all` and `ProjectStore.saveSite` did, row for row. Answers the made file's identity.
 */
export function buildSiteFile(
  path: string,
  name: string,
  content: NewSiteContent,
  timed: CreateStepTimer = untimed,
): FileIdentity {
  const tempPath = builtBeside(path, name, timed, content);
  try {
    return moveIntoPlace(tempPath, path, timed);
  } catch (error) {
    discardFile(tempPath);
    throw error;
  }
}
