import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  migrateSite,
  OLDEST_SITE_FORMAT,
  type PageName,
  pageDocumentId,
  pageNameSchema,
  pagePath,
  type SiteDoc,
  siteDocuments,
  siteFromDocuments,
  type VersionPublish,
  type VersionReason,
  versionPublishSchema,
} from "@webforge/model";
import type Database from "better-sqlite3";
import { z } from "zod";
import {
  blobsReachedBy,
  decodeDocument,
  type JsonValue,
  parseDocument,
  parseManifest,
  type VersionSpace,
  versionSpace,
} from "./blob-reach.js";
import {
  assetRow,
  blobRow,
  configureWrites,
  connect,
  documentBytes,
  INSERT_BLOB,
  JSON_MIME,
  UPSERT_ASSET,
  UPSERT_DOCUMENT,
} from "./connection.js";
import { stamped } from "./content-check.js";
import { createProjectFile, untimed, writeInPlace } from "./create-project.js";
import { ProjectFileError, ReadOnlyProjectError, StoreWriteError } from "./errors.js";
import { type Reclaimable, reclaimableIn } from "./give-back.js";
import { sha256 } from "./hash.js";
import {
  type MetaName,
  type MetaRead,
  type MetaValue,
  metaEntry,
  metaRow,
  UPSERT_META,
} from "./meta.js";
import { FORMAT_VERSION, LIVE_SITE_VERSIONS } from "./schema.js";
import {
  migrateSchema,
  readRow,
  reportDamageAsProjectFileError,
  toProjectFileError,
  validateProject,
} from "./schema-check.js";
import {
  ASSET_COLUMNS,
  blobRowSchema,
  documentRowSchema,
  recordedSiteFormat,
  recordedSiteName,
  siteFormatOf,
  toAssetInfo,
  toVersionInfo,
  VERSION_COLUMNS,
} from "./store-rows.js";
import type {
  AssetInfo,
  CreateProjectOptions,
  DocumentChange,
  NewAsset,
  OpenProjectOptions,
  ProjectInfo,
  SaveVersionOptions,
  StoredBlob,
  StoredDocument,
  StoredFormats,
  VersionInfo,
  VersionManifest,
  VersionUpdate,
  WriteParts,
} from "./store-types.js";
import { INSERT_VERSION, renamedColumn, versionRow } from "./version-rows.js";

/** `value` read as JSON; `undefined` when it isn't a string of JSON. */
function jsonOf(value: unknown): unknown {
  try {
    return typeof value === "string" ? JSON.parse(value) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A `.wforge` project file: an SQLite database holding the working copy as JSON documents,
 * content-addressed blobs and saved versions (research/stack/06, ADR 0003).
 *
 * The API is synchronous, like better-sqlite3: each call is one short transaction in the main
 * process. A store owns its file until {@link close} is called.
 */
export class ProjectStore {
  readonly #db: Database.Database;
  #info: ProjectInfo;
  /** Prepared statements by SQL text, compiled once per connection. */
  readonly #statements = new Map<string, Database.Statement>();
  /**
   * An older format's site as {@link readSite} migrated it, not written yet: reading never changes
   * the file (R14), so a site opened and closed unedited stays as it was. The first write saves it.
   */
  #unsavedMigration: SiteDoc | undefined;
  /** {@link OpenProjectOptions.beforeFormatChange}, until it has run. */
  #beforeFormatChange: ((formats: StoredFormats) => void) | undefined;
  /** {@link OpenProjectOptions.timedWrite}, if set. */
  readonly #timedWrite: ((parts: WriteParts) => void) | undefined;
  /**
   * The highest blob `rowid` as the file opened: what {@link reclaimable} counts as left from
   * before this opening (#2247).
   */
  #lastBlobAtOpen: number;

  private constructor(
    db: Database.Database,
    info: Omit<ProjectInfo, "olderSiteFormat">,
    hooks: Pick<OpenProjectOptions, "beforeFormatChange" | "timedWrite"> = {},
  ) {
    this.#db = db;
    // The blobs there as it opens (#2247), of a format whose tables this build knows.
    this.#lastBlobAtOpen = info.newerFormat
      ? 0
      : Number(db.prepare("SELECT coalesce(max(rowid), 0) FROM blobs").pluck().get());
    // Read from the file once, as it opens; from then on only a write changes `info`.
    this.#info = {
      ...info,
      name: (info.newerFormat ? undefined : this.#settingsName()) ?? info.name,
      olderSiteFormat: !info.newerFormat && this.#olderSiteFormat(),
    };
    this.#beforeFormatChange = info.readOnly ? undefined : hooks.beforeFormatChange;
    this.#timedWrite = hooks.timedWrite;
  }

  /**
   * Creates a new, empty project at `path`, replacing any file there, and opens it. The file is
   * built under a temporary name next to `path` and renamed into place, so a crash never leaves
   * a half-created project.
   */
  static create(path: string, options: CreateProjectOptions): ProjectStore {
    const file = createProjectFile(path, options.name, options.timed);
    options.placed?.(file);
    const timed = options.timed ?? untimed;
    return timed("check the new file", () => ProjectStore.open(path));
  }

  /**
   * Opens an existing project. The file is treated as untrusted: it must carry the Webforge
   * application id, pass SQLite's quick check, have exactly the tables of its format version and
   * valid metadata. Otherwise this throws a {@link ProjectFileError} and leaves the file untouched.
   *
   * An older format is read as it is, and migrated to {@link FORMAT_VERSION} by the first write
   * (never when opened read-only), so a file opened and closed unedited stays as it was (R14). A
   * file from a newer Webforge opens read-only, with `info.newerFormat` set, instead of failing.
   */
  static open(path: string, options: OpenProjectOptions = {}): ProjectStore {
    return ProjectStore.#open(path, options, { quickCheck: true });
  }

  /**
   * Opens a project read-only, as {@link open} does, but without SQLite's quick check, which reads
   * the whole file in one statement: seconds, for a large site on a slow disk. All that time it
   * holds the file against a save, and a thread told to stop can't until it ends (#2751). Every
   * other check is made.
   *
   * Only for a job that reads, in a thread, the file the app has open and so has checked already;
   * or that checks a backup (#3164), whose file is checked whole if it's restored and opened.
   * `open-without-quick-check.test.ts` names each one.
   */
  static openWithoutQuickCheck(path: string): ProjectStore {
    return ProjectStore.#open(path, { readOnly: true }, { quickCheck: false });
  }

  static #open(
    path: string,
    options: OpenProjectOptions,
    checks: Parameters<typeof validateProject>[1],
  ): ProjectStore {
    if (!existsSync(path)) {
      throw new ProjectFileError("not-found", "The project file does not exist");
    }
    const readOnly = options.readOnly === true;
    const db = connect(path, { readOnly });
    try {
      const validated = validateProject(db, checks);
      if (validated.newerFormat && !readOnly) {
        db.close();
        return ProjectStore.open(path, { readOnly: true });
      }
      if (readOnly) {
        return new ProjectStore(db, { ...validated, readOnly });
      }
      configureWrites(db);
      return new ProjectStore(db, { ...validated, readOnly }, options);
    } catch (error) {
      if (db.open) db.close();
      throw toProjectFileError(error);
    }
  }

  /** Facts about this project. */
  get info(): ProjectInfo {
    return this.#info;
  }

  /** Every document of the working copy, sorted by id. */
  readDocuments(): StoredDocument[] {
    return this.#prepare("SELECT id, kind, blob_hash AS hash FROM documents ORDER BY id")
      .all()
      .map((row) => {
        const { id, kind, hash } = readRow(documentRowSchema, row);
        return { id, kind, content: this.#readJsonBlob(hash) };
      });
  }

  /** Whether the working copy has no documents yet, as in a project just created. */
  isEmpty(): boolean {
    return this.#prepare("SELECT 1 FROM documents LIMIT 1").get() === undefined;
  }

  /** One document of the working copy, or `undefined` if there is none with this id. */
  readDocument(id: string): StoredDocument | undefined {
    const row = this.#prepare("SELECT id, kind, blob_hash AS hash FROM documents WHERE id = ?").get(
      id,
    );
    if (row === undefined) {
      return undefined;
    }
    const { kind, hash } = readRow(documentRowSchema, row);
    return { id, kind, content: this.#readJsonBlob(hash) };
  }

  /**
   * The site in the working copy, migrated to the current site format and validated. Reading never
   * writes: a site saved in an older format stays as it is on disk until the next commit, which
   * writes the migrated site with its changes, so opening and closing an old site leaves its file
   * unchanged and its documents never mix formats. Throws `SiteFormatError` from
   * `@webforge/model` for an invalid site or a newer site format.
   */
  readSite(): SiteDoc {
    const documents = this.readDocuments();
    const site = migrateSite(siteFromDocuments(documents));
    const storedVersion = siteFormatOf(documents);
    // Migrated in memory only: the next commit writes it, with its changes (see #unsavedMigration).
    this.#unsavedMigration =
      storedVersion !== site.formatVersion && !this.#info.readOnly ? site : undefined;
    return site;
  }

  /**
   * The site's format as the file stores it, not as {@link readSite} brings it up to date:
   * `undefined` for a file with no site yet, or a site that records no valid format (damage, which
   * reading the site reports as such). Opening checks it against the floor (5.53).
   */
  storedSiteFormat(): number | undefined {
    const site = this.readDocument("site");
    return recordedSiteFormat(site === undefined ? [] : [site]);
  }

  /**
   * Whether the site was saved at a format before the floor (5.53): a valid one, below it. A file
   * with no site, or a damaged one, isn't: reading it says what's wrong instead.
   */
  #olderSiteFormat(): boolean {
    const format = this.storedSiteFormat();
    return format !== undefined && format < OLDEST_SITE_FORMAT;
  }

  /**
   * The site's name in its settings, if the file has a site and it can be read. A damaged one
   * doesn't stop the file from opening: reading the site says what's wrong.
   */
  #settingsName(): string | undefined {
    try {
      return recordedSiteName(this.readDocument("settings")?.content);
    } catch {
      return undefined;
    }
  }

  /**
   * Writes a whole site in one transaction, e.g. a new or migrated one, and deletes the documents
   * of pages it no longer has. Saving edits uses {@link commit} with only the changed documents.
   */
  saveSite(site: SiteDoc): void {
    this.#assertWritable();
    // Before the migration it replaces is forgotten: the site written is in the current format.
    this.#keepBeforeFormatChange();
    // A whole site replaces whatever migration was waiting to be written.
    this.#unsavedMigration = undefined;
    this.commit(this.#siteChanges(site));
  }

  /** The changes that make the working copy `site`: its documents, without pages it no longer has. */
  #siteChanges(site: SiteDoc): DocumentChange[] {
    const keep = new Set(site.pageOrder.map(pageDocumentId));
    const stalePages = this.#prepare("SELECT id FROM documents WHERE kind = 'page'")
      .pluck()
      .all()
      .map(String)
      .filter((id) => !keep.has(id));
    return [
      ...siteDocuments(site).map((document) => ({ type: "put" as const, ...document })),
      ...stalePages.map((id) => ({ type: "delete" as const, id })),
    ];
  }

  /**
   * Applies `changes` to the working copy in one transaction: after a crash the file holds either
   * all of them or none. When this returns, the changes are on disk. The first commit after
   * {@link readSite} migrated an older format writes the migrated site too, in the same
   * transaction, so the file never holds documents of two formats.
   */
  commit(changes: readonly DocumentChange[]): void {
    const migrated = this.#unsavedMigration;
    if (migrated !== undefined) {
      this.#commit([...this.#siteChanges(migrated), ...changes]);
      this.#unsavedMigration = undefined;
      return;
    }
    this.#commit(changes);
  }

  #commit(changes: readonly DocumentChange[]): void {
    const upsert = this.#prepare(UPSERT_DOCUMENT);
    const remove = this.#prepare("DELETE FROM documents WHERE id = ?");
    this.#write(() => {
      for (const change of changes) {
        if (change.type === "put") {
          const data = documentBytes(change.id, change.content);
          upsert.run(change.id, change.kind, this.#insertBlob(data, JSON_MIME));
        } else {
          remove.run(change.id);
        }
      }
    });
    // Only once it's on disk: a commit that fails leaves the name the file has (#3147).
    for (const change of changes) {
      if (change.type !== "put" || change.id !== "settings") continue;
      const name = recordedSiteName(change.content);
      if (name !== undefined) this.#info = { ...this.#info, name };
    }
  }

  /**
   * Stores binary data, such as an image, and returns its SHA-256 hash. Storing the same bytes
   * again reuses the existing blob.
   */
  putBlob(data: Uint8Array, mime: string): string {
    return this.#write(() => this.#insertBlob(data, mime));
  }

  /** Whether a blob is stored under `hash`, without reading it. */
  hasBlob(hash: string): boolean {
    return this.#prepare("SELECT 1 FROM blobs WHERE hash = ?").get(hash) !== undefined;
  }

  /** The blob stored under `hash`, or `undefined` if there is none. */
  readBlob(hash: string): StoredBlob | undefined {
    const row = this.#prepare("SELECT mime, data FROM blobs WHERE hash = ?").get(hash);
    return row === undefined ? undefined : readRow(blobRowSchema, row);
  }

  /**
   * The working copy's documents as a version would hold them: each one's id, kind and blob,
   * sorted by id. {@link saveVersion} saves them later, as long as the site stays open: garbage
   * collection runs as it closes, or while it's open with what's held kept
   * ({@link blobsReachedBy}).
   */
  readManifest(): VersionManifest {
    return this.#prepare("SELECT id, kind, blob_hash AS hash FROM documents ORDER BY id")
      .all()
      .map((row) => readRow(documentRowSchema, row));
  }

  /**
   * Saves the working copy as a version, or the documents {@link readManifest} read earlier.
   * Versions share unchanged content with the working copy and with each other, so saving one
   * only writes a small manifest. Throws `StoreWriteError` when a document's blob has gone from the file.
   */
  saveVersion(name: string, reason: VersionReason, options: SaveVersionOptions = {}): VersionInfo {
    const documents = options.documents ?? this.readManifest();
    if (documents.some(({ hash }) => !this.hasBlob(hash))) {
      throw new StoreWriteError(
        "version-part-gone",
        "A document of the version is no longer in the file",
      );
    }
    const site = documents.find(({ id }) => id === "site");
    const id = randomUUID();
    // Read back as listed, which says whether the live site came from it now.
    return this.#write(() => {
      const row = versionRow(
        {
          id,
          name,
          reason,
          createdAt: new Date().toISOString(),
          siteFormat: siteFormatOf(
            site === undefined ? [] : [{ id: site.id, content: this.#readJsonBlob(site.hash) }],
          ),
          thumbnailHash: options.thumbnailHash,
          publishedTo: options.publishedTo,
        },
        documents,
      );
      this.#prepare(INSERT_VERSION).run(...row);
      return this.#readVersionInfo(id);
    });
  }

  /**
   * Version `id` as {@link listVersions} lists it, read inside a write, which has brought the file
   * to this format already; it must be there.
   */
  #readVersionInfo(id: string): VersionInfo {
    return toVersionInfo(this.#selectVersions(FORMAT_VERSION, "WHERE id = ?").get(id));
  }

  /**
   * The versions of a file in `format` as {@link toVersionInfo} reads them, after `clause`; the
   * alias is what {@link VERSION_COLUMNS} names the table by.
   */
  #selectVersions(format: number, clause: string) {
    return this.#prepare(
      `SELECT ${VERSION_COLUMNS(format)} FROM versions AS versions_v1 ${clause}`,
    );
  }

  /**
   * Renames version `id` or keeps it (#1484, #1494), and gives whether there is such a version.
   * An empty name puts back the one it was saved with. Keeping a version the person saved changes
   * nothing: it is kept anyway. Neither touches the site, so neither is an undo step.
   */
  updateVersion(id: string, update: VersionUpdate): boolean {
    return this.#write(() => {
      const { name, kept } = update;
      if (name !== undefined) {
        this.#prepare("UPDATE versions SET renamed = ? WHERE id = ?").run(renamedColumn(name), id);
      }
      if (kept !== undefined) {
        this.#prepare("UPDATE versions SET kept = ? WHERE id = ? AND kind = 'auto'").run(
          kept ? 1 : 0,
          id,
        );
      }
      return this.#prepare("SELECT 1 FROM versions WHERE id = ?").get(id) !== undefined;
    });
  }

  /**
   * Records where version `id` was published and what the live check found (ADR 0018 §3), as a
   * republish of it finishes. Gives whether there is such a version.
   */
  recordPublish(id: string, publishedTo: VersionPublish): boolean {
    const text = JSON.stringify(versionPublishSchema.parse(publishedTo));
    return this.#write(
      () =>
        this.#prepare("UPDATE versions SET published_to = ? WHERE id = ?").run(text, id).changes >
        0,
    );
  }

  /**
   * Gives version `id` its picture, `data` (a JPEG), drawn after it was saved (#1561), and gives
   * whether there is such a version. The picture's blob and the version's row are written in one
   * transaction, so a version never names a picture the file doesn't hold.
   */
  setVersionThumbnail(id: string, data: Uint8Array): boolean {
    return this.#write(() => {
      if (this.#prepare("SELECT 1 FROM versions WHERE id = ?").get(id) === undefined) return false;
      const hash = this.#insertBlob(data, "image/jpeg");
      this.#prepare("UPDATE versions SET thumbnail_hash = ? WHERE id = ?").run(hash, id);
      return true;
    });
  }

  /**
   * Deletes version `id`, and gives whether there was one. The space it alone kept is freed once
   * the site closes and its file is cleaned up.
   */
  deleteVersion(id: string): boolean {
    return this.#write(
      () => this.#prepare("DELETE FROM versions WHERE id = ?").run(id).changes > 0,
    );
  }

  /**
   * Takes back version `id`, saved for a publish that then didn't go live (#3178): deleted, or, once
   * the person has renamed or kept it, one of their own, so nothing says it was published. One with a
   * publish recorded since is left as it is.
   */
  withdrawVersion(id: string): void {
    const mine = "id = ? AND reason = 'on-publish' AND published_to IS NULL";
    this.#write(() => {
      this.#prepare(`DELETE FROM versions WHERE ${mine} AND renamed IS NULL AND kept = 0`).run(id);
      this.#prepare(
        `UPDATE versions SET kind = 'manual', reason = 'manual', kept = 0 WHERE ${mine}`,
      ).run(id);
    });
  }

  /**
   * Deletes all but the newest `keep` of the versions Webforge saved (P3), and gives how many it
   * deleted. The person's own versions are never deleted, nor those they keep (#1494), which don't
   * count towards `keep`, nor the versions the live site came from ({@link LIVE_SITE_VERSIONS}),
   * which a restore or a republish may need however many daily versions followed them.
   */
  pruneAutoVersions(keep: number): number {
    const kept = z.int().nonnegative().parse(keep);
    return this.#write(
      () =>
        this.#prepare(
          `DELETE FROM versions WHERE kind = 'auto' AND kept = 0
           AND rowid NOT IN (
             SELECT rowid FROM versions WHERE kind = 'auto' AND kept = 0
             ORDER BY rowid DESC LIMIT ?
           )
           AND rowid NOT IN (${LIVE_SITE_VERSIONS})`,
        ).run(kept).changes,
    );
  }

  /**
   * After Version History's Clean up, which left nothing unreferenced but what it kept: the blobs
   * there now count as there at the opening (#2247). Its VACUUM may number them afresh, so a blob
   * stored later could otherwise fall under the mark {@link reclaimable} goes by. Reads only.
   */
  noteCleanedUp(): void {
    this.#lastBlobAtOpen = Number(
      this.#db.prepare("SELECT coalesce(max(rowid), 0) FROM blobs").pluck().get(),
    );
  }

  /** How much of the file the versions take, all of them and each alone (4.6). */
  versionSpace(): VersionSpace {
    return versionSpace(this.#db);
  }

  /**
   * What Version History's Clean up would give back to the disk that was there as the site opened,
   * keeping `keep` (what Undo and a held publish need, as Clean up keeps them), and the file's size
   * (#2247): see `reclaimableIn`, which leaves this sitting's own leftovers out. A dry run,
   * read-only by construction.
   */
  reclaimable(keep: Iterable<string> = []): Reclaimable {
    return reclaimableIn(this.#db, new Set(keep), this.#lastBlobAtOpen);
  }

  /** Saved versions, newest first. */
  listVersions(): VersionInfo[] {
    return this.#selectVersions(this.#info.formatVersion, "ORDER BY rowid DESC")
      .all()
      .map(toVersionInfo);
  }

  /**
   * A saved version's documents as {@link readManifest} lists the working copy's (each one's id,
   * kind and blob), or `undefined` if there is no such version: what a republish holds while it
   * runs (4.6b), so a clean-up keeps what it reaches even if the version is deleted meanwhile.
   */
  readVersionManifest(id: string): VersionManifest | undefined {
    const row = this.#prepare("SELECT manifest FROM versions WHERE id = ?").get(id);
    if (row === undefined) {
      return undefined;
    }
    const { manifest } = readRow(z.object({ manifest: z.string() }), row);
    return parseManifest(manifest).documents;
  }

  /** The documents of a saved version sorted by id, or `undefined` if there is no such version. */
  readVersion(id: string): StoredDocument[] | undefined {
    return this.readVersionManifest(id)?.map(({ id: documentId, kind, hash }) => ({
      id: documentId,
      kind,
      content: this.#readJsonBlob(hash),
    }));
  }

  /**
   * The site saved as version `id`, migrated to the current site format and validated as
   * {@link readSite}'s is, or `undefined` if there is no such version: what Restore and Republish
   * (4.6) take. Throws `SiteFormatError` from `@webforge/model` for an invalid site or a newer
   * site format.
   */
  readVersionSite(id: string): SiteDoc | undefined {
    const documents = this.readVersion(id);
    return documents === undefined ? undefined : migrateSite(siteFromDocuments(documents));
  }

  /**
   * The title of each page of version `id`, or of the working copy without one, by the file it's
   * published as (`about.html`); none for a version that isn't there. Only the pages' names are
   * read, neither migrated nor checked, which takes a small part of {@link readVersionSite}'s time
   * (#3197). `read` keeps what each stored page said, by its hash: most versions share most pages.
   */
  readPageTitles(
    id: string | undefined,
    read: Map<string, PageName | undefined> = new Map(),
  ): ReadonlyMap<string, string> {
    const manifest = id === undefined ? this.readManifest() : this.readVersionManifest(id);
    const site = manifest?.find(({ kind }) => kind === "site");
    const home =
      site &&
      z.object({ homePageId: pageNameSchema.shape.id }).safeParse(this.#readJsonBlob(site.hash));
    const titles = new Map<string, string>();
    if (manifest === undefined || home?.success !== true) return titles;
    for (const { kind, hash } of manifest) {
      if (kind !== "page") continue;
      if (!read.has(hash)) read.set(hash, pageNameSchema.safeParse(this.#readJsonBlob(hash)).data);
      const page = read.get(hash);
      if (page !== undefined)
        titles.set(`${pagePath(page, home.data.homePageId)}.html`, page.title);
    }
    return titles;
  }

  /**
   * Stores an imported file's original bytes, unmodified (X2), and records it as a Media item's
   * asset, in one transaction. Importing the same bytes again reuses the blob; a new `mediaId`
   * row points at it. Replacing an item's file gives its `mediaId` a new blob.
   */
  putAsset(asset: NewAsset): AssetInfo {
    return this.#write(() => {
      const hash = this.#insertBlob(asset.data, asset.mime);
      // The blob first, then the row, which reads `asset.originalName`: the crash test's writer
      // holds in that read to be killed inside this transaction (test/crash-and-sync.test.ts,
      // #2331), so a change of order would leave its first round testing nothing.
      this.#prepare(UPSERT_ASSET).run(...assetRow(asset, hash));
      return {
        mediaId: asset.mediaId,
        hash,
        mime: asset.mime,
        width: asset.width,
        height: asset.height,
        originalName: asset.originalName,
      };
    });
  }

  /** The asset of a Media item, or `undefined` if none was imported under this id. */
  readAsset(mediaId: string): AssetInfo | undefined {
    const row = this.#prepare(`SELECT ${ASSET_COLUMNS} FROM assets WHERE media_id = ?`).get(
      mediaId,
    );
    return row === undefined ? undefined : toAssetInfo(row);
  }

  /** Every asset, sorted by media id. */
  listAssets(): AssetInfo[] {
    return this.#prepare(`SELECT ${ASSET_COLUMNS} FROM assets ORDER BY media_id`)
      .all()
      .map(toAssetInfo);
  }

  /**
   * The blobs `documents` reach: their own, and every hash their content names (a Media item's
   * original, a bundled file). What a clean-up of the open site keeps of a manifest held for later
   * (4.5's publish), or of the working copy as the site opened, which Undo can bring back (4.6).
   */
  blobsReachedBy(documents: VersionManifest): Set<string> {
    return blobsReachedBy(
      this.#db,
      documents.map(({ hash }) => hash),
    );
  }

  /**
   * Copies the project to `path` with SQLite's online backup API (06: "Backups"): a consistent
   * copy even while the site is being edited, written in steps so the main process stays
   * responsive. The copy is built under a temporary name and renamed into place, so `path` never
   * holds half a backup.
   *
   * The copy is read through a connection of its own, so this store can be closed (another site
   * opened, the app quit) while a backup is still running.
   */
  async backupTo(path: string): Promise<void> {
    const source = connect(this.#db.name, { readOnly: true });
    try {
      await writeInPlace(path, (temp) => source.backup(temp));
    } finally {
      source.close();
    }
  }

  /**
   * The site's setting `name` (#1992, see {@link META}), checked: its value as the file holds it,
   * or its fallback when the file has none or one its schema doesn't take. A setting with a more
   * lenient `read` keeps what it can of a damaged value.
   */
  readMeta<K extends MetaName>(name: K): MetaRead<K> {
    const entry = metaEntry(name);
    const stored = this.#prepare("SELECT value FROM meta WHERE key = ?").get(entry.key) as
      | { value: unknown }
      | undefined;
    const value = entry.json ? jsonOf(stored?.value) : stored?.value;
    if (entry.read !== undefined) return entry.read(value) as MetaRead<K>;
    const checked = entry.schema.safeParse(value);
    // A copy, so a caller that changes what it's given can't change the next read's fallback.
    return (checked.success ? checked.data : structuredClone(entry.fallback)) as MetaRead<K>;
  }

  /** Remembers the site's setting `name` (#1992, see {@link META}) as `value`, checked first. */
  writeMeta<K extends MetaName>(name: K, value: MetaValue<K>): void {
    const row = metaRow(name, value);
    this.#write(() => {
      this.#prepare(UPSERT_META).run(...row);
    });
  }

  /** Closes the file. With the rollback journal, no side files are left next to it. */
  close(): void {
    this.#db.close();
  }

  /**
   * Runs `change` as one write: refused on a read-only project, in one transaction, which records
   * the content fingerprint (#295) before it commits, if it changed a row (`stamped`). Every write
   * goes through here, so none can leave a fingerprint that no longer matches its rows and make a
   * healthy file open as corrupt; `test/write-paths.test.ts` keeps it that way.
   *
   * The first write to a file of an older format migrates its tables first, in the same
   * transaction, as the first commit writes a migrated site (ADR 0012, decision 5).
   */
  #write<T>(change: () => T): T {
    this.#assertWritable();
    this.#keepBeforeFormatChange();
    const from = this.#info.formatVersion;
    const timed = this.#timedWrite;
    const start = timed === undefined ? 0 : performance.now();
    const result = stamped(
      this.#db,
      () => {
        if (from < FORMAT_VERSION) migrateSchema(this.#db, from);
        return change();
      },
      // Its two parts, once it has committed (#1621): the rest of its time is BEGIN and COMMIT.
      timed === undefined
        ? undefined
        : (changesMs) => timed({ changesMs, flushMs: performance.now() - start - changesMs }),
    );
    if (from < FORMAT_VERSION) this.#info = { ...this.#info, formatVersion: FORMAT_VERSION };
    return result;
  }

  /**
   * Runs {@link OpenProjectOptions.beforeFormatChange} once, before the first write that changes
   * the file's format (its tables) or the site's (a migration `readSite` has waiting). It throws
   * through, so that write doesn't happen.
   */
  #keepBeforeFormatChange(): void {
    const keep = this.#beforeFormatChange;
    if (keep === undefined) return;
    if (this.#info.formatVersion >= FORMAT_VERSION && this.#unsavedMigration === undefined) return;
    const site = this.readDocument("site");
    keep({
      fileFormat: this.#info.formatVersion,
      siteFormat: siteFormatOf(site === undefined ? [] : [site]),
    });
    this.#beforeFormatChange = undefined;
  }

  #assertWritable(): void {
    if (this.#info.readOnly) {
      throw new ReadOnlyProjectError();
    }
  }

  #prepare(sql: string): Database.Statement {
    let statement = this.#statements.get(sql);
    if (statement === undefined) {
      statement = this.#db.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }

  #insertBlob(data: Uint8Array, mime: string): string {
    const hash = sha256(data);
    this.#prepare(INSERT_BLOB).run(...blobRow(hash, mime, data));
    return hash;
  }

  #readJsonBlob(hash: string): JsonValue {
    return parseDocument(this.#readJsonText(hash));
  }

  /** A document's blob as text, unparsed. */
  #readJsonText(hash: string): string {
    return decodeDocument(this.readBlob(hash)?.data);
  }
}

reportDamageAsProjectFileError(ProjectStore);
