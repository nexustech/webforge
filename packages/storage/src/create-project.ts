import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, openSync, readdirSync, renameSync, rmSync } from "node:fs";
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
import { type FileIdentity, fileIdentity } from "./file-identity.js";
import { sha256 } from "./hash.js";
import {
  type MetaValue,
  metaRow,
  PACKAGED_META,
  type PackagedMetaName,
  UPSERT_META,
} from "./meta.js";
import { APPLICATION_ID, FORMAT_VERSION, SCHEMA } from "./schema.js";
import { siteFormatOf } from "./store-rows.js";
import type {
  CreateStepTimer,
  NewAsset,
  NewVersion,
  StoredBlob,
  VersionManifest,
} from "./store-types.js";
import { INSERT_VERSION, versionRow } from "./version-rows.js";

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
 * power going): `.<name>.<uuid>.tmp`, as {@link tempPathFor} names them, and the journal an earlier
 * Webforge may have left beside one (`.tmp-journal`, #1870). Only `path`'s own: another site's in the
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

/**
 * Deletes what a create of the site at `path` left beside it, unfinished ({@link leftoversOf}): the
 * next create of the same site does it first, and so does stopping a build part-way (#2751).
 */
export function removeUnfinished(path: string): void {
  for (const leftover of leftoversOf(path)) rmSync(leftover, { force: true });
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
 * What {@link buildSiteFile} fills a new site's file with (#2614): its images, as their Media items'
 * assets, each with the hash its bytes have when the caller has it already, and the site. One from
 * a site's ZIP or a version (#2751) also brings the rest of what it had.
 */
export type NewSiteContent = {
  readonly assets: readonly { readonly asset: NewAsset; readonly hash?: string }[];
  readonly site: SiteDoc;
  /** The other files the site names by their hash, such as bundled code (3.9). */
  readonly files?: readonly StoredBlob[];
  /** The person's choices for the site, which a round trip keeps (A26). */
  readonly project?: { readonly [K in PackagedMetaName]: MetaValue<K> };
  /** Its versions, newest first, as `ProjectStore.listVersions` lists them. */
  readonly versions?: readonly { readonly version: NewVersion; readonly site: SiteDoc }[];
};

/**
 * Builds a new project named `name` at `tempPath`, with one flush (#1625): empty, or filled with
 * `content` (#2614, ADR 0029). Nothing opens the temporary file but this, and a failure deletes
 * it, so while it's built it needs neither a journal nor a flush on every write (ADR 0003's one
 * exception): on Windows runners, those flushes and their journals now and then took seconds. In
 * this order:
 * 1. built in one transaction, with `journal_mode = OFF` and `synchronous = OFF` on this
 *    connection only: the tables and metadata ("make the file"), then any images and files ("store the
 *    images"), the site's documents, choices and versions ("save the site"), and the content
 *    fingerprint;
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
      timed("store the images", () => {
        const store = blobStorer(db);
        for (const { data, mime } of content.files ?? []) store(data, mime);
        insertAssets(db, content.assets);
      });
      timed("save the site", () => {
        insertDocuments(db, content.site);
        insertChoices(db, content.project);
        insertVersions(db, content.versions ?? []);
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

/** Stores a file's bytes in `db`, giving their hash; bytes it has already are stored once. */
function blobStorer(db: Database.Database) {
  const blob = db.prepare(INSERT_BLOB);
  return (data: Uint8Array, mime: string): string => {
    const hash = sha256(data);
    blob.run(...blobRow(hash, mime, data));
    return hash;
  };
}

/** Stores the bytes of each of `site`'s documents, giving what a version's manifest lists. */
function storeDocuments(db: Database.Database, site: SiteDoc): VersionManifest {
  const store = blobStorer(db);
  return siteDocuments(site).map(({ id, kind, content }) => ({
    id,
    kind,
    hash: store(documentBytes(id, content), JSON_MIME),
  }));
}

/** Stores the site's documents as `ProjectStore.saveSite` commits them to a new file. */
function insertDocuments(db: Database.Database, site: SiteDoc): void {
  const document = db.prepare(UPSERT_DOCUMENT);
  for (const { id, kind, hash } of storeDocuments(db, site)) document.run(id, kind, hash);
}

/** Records the person's choices for the site, if it brings any, as `ProjectStore.writeMeta` does. */
function insertChoices(db: Database.Database, project: NewSiteContent["project"]): void {
  if (project === undefined) return;
  const record = db.prepare(UPSERT_META);
  for (const name of PACKAGED_META) record.run(...metaRow(name, project[name]));
}

/**
 * Stores the versions a site brings (4.7), each with its own id, name, reason and time: oldest
 * first, so they list in the order given.
 */
function insertVersions(
  db: Database.Database,
  versions: NonNullable<NewSiteContent["versions"]>,
): void {
  const record = db.prepare(INSERT_VERSION);
  for (const { version, site } of versions.toReversed()) {
    // Sorted by id, as `ProjectStore.readManifest` lists them.
    const documents = storeDocuments(db, site).toSorted((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const siteFormat = siteFormatOf(siteDocuments(site));
    record.run(...versionRow({ ...version, siteFormat, thumbnailHash: undefined }, documents));
  }
}

/**
 * Renames the finished file at `tempPath` over `path`, the one moment a file there is replaced, and
 * on macOS and Linux flushes its folder, so the rename is kept too.
 *
 * Answers the file's identity, for whoever may have to remove it: taken before the rename, so no
 * other file put at `path` since can be taken for it (#3162).
 */
function moveIntoPlace(tempPath: string, path: string, timed: CreateStepTimer): FileIdentity {
  const identity = fileIdentity(tempPath);
  timed("move into place", () => {
    renameSync(tempPath, path);
    flushFolderOf(path);
  });
  return identity;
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
  return makeFile(path, name, timed);
}

/**
 * Makes the new project's file at `path`: empty, or filled with `content`. First deletes what an
 * earlier create of the same site left ({@link removeUnfinished}). One that fails deletes its file.
 * Answers the made file's identity.
 */
function makeFile(
  path: string,
  name: string,
  timed: CreateStepTimer,
  content?: NewSiteContent,
): FileIdentity {
  removeUnfinished(path);
  const tempPath = tempPathFor(path);
  try {
    buildProjectFile(tempPath, name, timed, content);
    return moveIntoPlace(tempPath, path, timed);
  } catch (error) {
    // With no journal, a failed build can't be rolled back: the whole file goes.
    rmSync(tempPath, { force: true });
    throw error;
  }
}

/**
 * Writes a new site's file named `name` at `path`, whole: its tables and all of `content` in one
 * transaction, with no journal and one flush, then renamed over `path` (#2614, #2751, ADR 0029). A
 * thread runs it, off the main thread, while nothing has the file open. A file at `path` is
 * replaced only by a whole new site: a build that fails, or a crash, leaves it as it was, and the
 * temporary file goes (or, after a crash, goes with the next create of the same site). The made
 * file holds what `ProjectStore`'s own writes would have, row for row. Answers its identity.
 */
export function buildSiteFile(
  path: string,
  name: string,
  content: NewSiteContent,
  timed: CreateStepTimer = untimed,
): FileIdentity {
  return makeFile(path, name, timed, content);
}
