import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  DEFAULT_EXPORT_CHOICES,
  type EditorMode,
  type ExportChoices,
  editorModeSchema,
  exportChoicesSchema,
  migrateSite,
  type PublishDestination,
  pageDocumentId,
  publishDestinationsFrom,
  publishDestinationsSchema,
  type SiteDoc,
  siteCheckIgnoredSchema,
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
  collectGarbage,
  decodeDocument,
  type GarbageReport,
  type JsonValue,
  parseDocument,
  parseManifest,
  type VersionSpace,
  versionSpace,
} from "./blob-reach.js";
import { configureWrites, connect, INSERT_BLOB, sha256, UPSERT_ASSET } from "./connection.js";
import { stamped } from "./content-check.js";
import { createProjectFile, stageProjectFile, untimed, writeInPlace } from "./create-project.js";
import { ProjectFileError, ReadOnlyProjectError, StoreWriteError } from "./errors.js";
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
  siteFormatOf,
  toAssetInfo,
  toVersionInfo,
  VERSION_COLUMNS,
} from "./store-rows.js";
import {
  type AssetInfo,
  type CreateProjectOptions,
  type DocumentChange,
  kindOf,
  type MetaKey,
  type NewAsset,
  type NewVersion,
  type OpenProjectOptions,
  type ProjectInfo,
  type SaveVersionOptions,
  type StoredBlob,
  type StoredDocument,
  type StoredFormats,
  type VersionInfo,
  type VersionManifest,
  type VersionUpdate,
  type WriteParts,
} from "./store-types.js";

const JSON_MIME = "application/json";

/**
 * A new project built and opened under a temporary name, to be filled before it's placed (#1870):
 * see {@link ProjectStore.stage}.
 */
export type StagedProject = {
  /** The project, open on its temporary file: everything written to it goes there. */
  readonly store: ProjectStore;
  /** Where it is until it's placed: for the storage writer's own connection to it. */
  readonly tempPath: string;
  /**
   * Closes it, renames it over the path it's for, and opens it there. Every other connection to it
   * must be closed first: one still open leaves a journal, which fails the move.
   */
  readonly place: () => ProjectStore;
  /** Closes it and deletes it, leaving the path it was for as it was. */
  readonly discard: () => void;
};

/** A version's `renamed` column: the person's name, trimmed, or `NULL` for none (#1484). */
const renamedColumn = (name: string | undefined): string | null => {
  const renamed = name?.trim() ?? "";
  return renamed === "" ? null : renamed;
};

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

  private constructor(
    db: Database.Database,
    info: ProjectInfo,
    hooks: Pick<OpenProjectOptions, "beforeFormatChange" | "timedWrite"> = {},
  ) {
    this.#db = db;
    this.#info = info;
    this.#beforeFormatChange = info.readOnly ? undefined : hooks.beforeFormatChange;
    this.#timedWrite = hooks.timedWrite;
  }

  /**
   * Creates a new, empty project at `path`, replacing any file there, and opens it. The file is
   * built under a temporary name next to `path` and renamed into place, so a crash never leaves
   * a half-created project.
   */
  static create(path: string, options: CreateProjectOptions): ProjectStore {
    createProjectFile(path, options.name, options.timed);
    const timed = options.timed ?? untimed;
    return timed("check the new file", () => ProjectStore.open(path));
  }

  /**
   * Creates a new, empty project to fill before it's at `path` (#1870): built under a temporary
   * name beside it and opened there. {@link StagedProject.place} moves it over `path` once filled;
   * until then a file at `path` is as it was, and {@link StagedProject.discard} leaves it so.
   */
  static stage(path: string, options: CreateProjectOptions): StagedProject {
    const staged = stageProjectFile(path, options.name, options.timed);
    const timed = options.timed ?? untimed;
    let store: ProjectStore;
    try {
      store = timed("check the new file", () => ProjectStore.open(staged.tempPath));
    } catch (error) {
      staged.discard();
      throw error;
    }
    return {
      store,
      tempPath: staged.tempPath,
      place: () => {
        store.close();
        staged.place();
        return ProjectStore.open(path);
      },
      discard: () => {
        store.close();
        staged.discard();
      },
    };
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
    if (!existsSync(path)) {
      throw new ProjectFileError("not-found", "The project file does not exist");
    }
    const readOnly = options.readOnly === true;
    const db = connect(path, { readOnly });
    try {
      const validated = validateProject(db);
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
    const upsert = this.#prepare(
      `INSERT INTO documents (id, kind, blob_hash) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, blob_hash = excluded.blob_hash`,
    );
    const remove = this.#prepare("DELETE FROM documents WHERE id = ?");
    this.#write(() => {
      for (const change of changes) {
        if (change.type === "put") {
          const json = JSON.stringify(change.content);
          if (json === undefined) {
            throw new TypeError(`Document "${change.id}" has no JSON content`);
          }
          const data = Buffer.from(json, "utf8");
          upsert.run(change.id, change.kind, this.#insertBlob(data, JSON_MIME));
        } else {
          remove.run(change.id);
        }
      }
    });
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
      this.#insertVersion(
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
      return this.#readVersionInfo(id);
    });
  }

  /**
   * Adds a saved version as it was in another project, with its own id, name, reason and time and
   * its documents: a version brought in from a site's ZIP (4.7). It goes after the versions this
   * project has, so add them oldest first.
   */
  addVersion(
    version: NewVersion,
    documents: readonly { readonly id: string; readonly kind: string; readonly content: unknown }[],
  ): void {
    this.#write(() => {
      // Sorted by id, as readManifest lists them.
      const manifest: VersionManifest = [...documents]
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map(({ id, kind, content }) => ({
          id,
          kind,
          hash: this.#insertBlob(Buffer.from(JSON.stringify(content), "utf8"), JSON_MIME),
        }));
      this.#insertVersion(
        { ...version, siteFormat: siteFormatOf(documents), thumbnailHash: undefined },
        manifest,
      );
    });
  }

  #insertVersion(
    version: NewVersion &
      Pick<VersionInfo, "siteFormat" | "thumbnailHash"> &
      Partial<Pick<VersionInfo, "publishedTo">>,
    documents: VersionManifest,
  ): void {
    const kind = kindOf(version.reason);
    this.#prepare(
      `INSERT INTO versions (id, name, kind, created_at, format_version, manifest, reason,
         site_format, thumbnail_hash, published_to, renamed, kept)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      version.id,
      version.name,
      kind,
      version.createdAt,
      FORMAT_VERSION,
      JSON.stringify({ documents }),
      version.reason,
      version.siteFormat,
      version.thumbnailHash ?? null,
      version.publishedTo === undefined
        ? null
        : JSON.stringify(versionPublishSchema.parse(version.publishedTo)),
      renamedColumn(version.renamed),
      // Only a version Webforge saved can be kept: the person's own are kept anyway.
      version.kept === true && kind === "auto" ? 1 : 0,
    );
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

  /** How much of the file the versions take, all of them and each alone (4.6). */
  versionSpace(): VersionSpace {
    return versionSpace(this.#db);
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
   * Stores an imported file's original bytes, unmodified (X2), and records it as a Media item's
   * asset, in one transaction. Importing the same bytes again reuses the blob; a new `mediaId`
   * row points at it. Replacing an item's file gives its `mediaId` a new blob.
   */
  putAsset(asset: NewAsset): AssetInfo {
    return this.#write(() => {
      const hash = this.#insertBlob(asset.data, asset.mime);
      this.#prepare(UPSERT_ASSET).run(
        asset.mediaId,
        hash,
        asset.mime,
        asset.width ?? null,
        asset.height ?? null,
        asset.originalName,
      );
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
   * Deletes blobs nothing refers to any more, and the assets that point at them (06: "garbage
   * collection"). A blob is kept when the working copy or any version stores a document in it, a
   * hash in such a document names it (media metadata), or it is a version's picture.
   *
   * Run it only when no undo step can bring a reference back: when a site is opened, before any
   * editing, or when it is closed, after the last save. A deleted image stays restorable by Undo
   * until then. Freed pages are reused by later writes; the file does not shrink until a VACUUM.
   * The app cleans a site's file up as it closes, on the storage writer's connection
   * (`SiteFileWriter.cleanUp`, ADR 0013).
   *
   * With nothing to remove it writes nothing (see `#write`): the file's bytes and modified time
   * stay as they were, so a site opened and closed unchanged isn't synced or backed up again.
   */
  collectGarbage(): GarbageReport {
    return this.#write(() => collectGarbage(this.#db));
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

  /** The editor's mode for this site; Design until someone switches it. */
  readEditorMode(): EditorMode {
    const mode = editorModeSchema.safeParse(this.#readMeta("editor_mode"));
    return mode.success ? mode.data : "design";
  }

  /** Remembers the editor's mode for this site. */
  writeEditorMode(mode: EditorMode): void {
    this.#writeMeta("editor_mode", editorModeSchema.parse(mode));
  }

  /** What the person last chose when exporting this site; the defaults until then. */
  readExportChoices(): ExportChoices {
    const choices = exportChoicesSchema.safeParse(this.#readMetaJson("export_choices"));
    return choices.success ? choices.data : DEFAULT_EXPORT_CHOICES;
  }

  /** Remembers what the person chose when exporting this site. */
  writeExportChoices(choices: ExportChoices): void {
    const value = JSON.stringify(exportChoicesSchema.parse(choices));
    this.#writeMeta("export_choices", value);
  }

  /** What the person ignored in Site Check (3.6), by finding; nothing until then. */
  readSiteCheckIgnored(): string[] {
    const ignored = siteCheckIgnoredSchema.safeParse(this.#readMetaJson("site_check_ignored"));
    return ignored.success ? ignored.data : [];
  }

  /** Remembers what the person ignored in Site Check, replacing what was remembered. */
  writeSiteCheckIgnored(ignored: readonly string[]): void {
    const value = JSON.stringify(siteCheckIgnoredSchema.parse(ignored));
    this.#writeMeta("site_check_ignored", value);
  }

  /**
   * When this site last went live (4.5): ISO 8601, UTC, or `undefined` if it never has. Kept apart
   * from the versions, so deleting the one a publish saved doesn't lose it; Site Check reads it for
   * the year a published site shows (F-CM-8).
   */
  readLastPublishedAt(): string | undefined {
    const at = z.iso.datetime().safeParse(this.#readMeta("last_published_at"));
    return at.success ? at.data : undefined;
  }

  /** Remembers that this site went live at `at`, an ISO 8601 time in UTC. */
  writeLastPublishedAt(at: string): void {
    const value = z.iso.datetime().parse(at);
    this.#writeMeta("last_published_at", value);
  }

  /**
   * Where this site is published to (4.4a, ADR 0018 §2): beside the site document, so never undone
   * or copied into a version. A damaged entry is left out, keeping the others; none until then.
   */
  readPublishDestinations(): PublishDestination[] {
    return publishDestinationsFrom(this.#readMetaJson("publish_destinations"));
  }

  /** Remembers where this site is published to, replacing the list that was there. */
  writePublishDestinations(destinations: readonly PublishDestination[]): void {
    const value = JSON.stringify(publishDestinationsSchema.parse(destinations));
    this.#writeMeta("publish_destinations", value);
  }

  /** Meta's value for `key` as the file holds it; `undefined` when it has none. */
  #readMeta(key: MetaKey): unknown {
    const row = this.#prepare("SELECT value FROM meta WHERE key = ?").get(key) as
      | { value: unknown }
      | undefined;
    return row?.value;
  }

  /** Meta's value for `key` read as JSON; `undefined` when it has none, or it isn't JSON. */
  #readMetaJson(key: MetaKey): unknown {
    const value = this.#readMeta(key);
    try {
      return typeof value === "string" ? JSON.parse(value) : undefined;
    } catch {
      return undefined;
    }
  }

  /** Sets meta's `key` to `value`, already checked, in a write of its own. */
  #writeMeta(key: MetaKey, value: string): void {
    this.#write(() => {
      this.#prepare(
        `INSERT INTO meta (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      ).run(key, value);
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
    // The site's format as stored, not as `readSite` brought it up to date in memory.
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
    this.#prepare(INSERT_BLOB).run(hash, mime, data.byteLength, data);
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
