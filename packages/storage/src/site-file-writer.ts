import type Database from "better-sqlite3";
import { collectGarbage, type GarbageReport } from "./blob-reach.js";
import {
  assetRow,
  blobRow,
  configureWrites,
  connect,
  INSERT_BLOB,
  sha256,
  UPSERT_ASSET,
} from "./connection.js";
import { stamped } from "./content-check.js";
import { ProjectFileError, StoreWriteError, VacuumFailedError } from "./errors.js";
import { fileSpace, worthGivingBack } from "./give-back.js";
import { APPLICATION_ID } from "./schema.js";
import type { NewAsset } from "./store-types.js";

/**
 * The most a file may keep for {@link SiteFileWriter.cleanUp} to VACUUM it. A VACUUM can't be
 * stopped once it has started, not even by stopping the thread, and it takes about 45 ms a MB kept
 * on a fast disk (measured for #664), so this keeps it well inside the 5 s the main process gives
 * a clean-up. A larger file is left for Version History's Clean up (4.6), which says it's working.
 */
const VACUUM_MAX_KEPT_BYTES = 16 * 1024 * 1024;

/**
 * What {@link SiteFileWriter.cleanUp} did: the blobs and assets it removed, whether it VACUUMed,
 * and how many bytes the file gave back to the disk.
 */
export type CleanUpReport = GarbageReport & {
  readonly vacuumed: boolean;
  readonly freedBytes: number;
};

/** How {@link SiteFileWriter.cleanUp} cleans up. */
export type CleanUpOptions = {
  /**
   * Blobs to keep though nothing in the file refers to them: while the site is open, what Undo can
   * still bring back and what a publish holds (Version History's Clean up, 4.6).
   */
  readonly keep?: Iterable<string>;
  /**
   * `bounded` (as a site closes): a VACUUM only when enough of the file is free
   * (`worthGivingBack`) and it's small enough to rewrite quickly, and the clean-up removed
   * something or the site was `edited`. `always` (Version History's Clean up, which shows it's
   * working): a VACUUM whenever any of the file is free, however large.
   */
  readonly vacuum?: "bounded" | "always";
  /**
   * The site was changed this opening, so the file is written anyway (#2247): a `bounded` VACUUM
   * then gives back free space a clean-up left before, such as one stopped between its collection
   * and its VACUUM. Without it, a file with nothing to remove is never written (#661).
   */
  readonly edited?: boolean;
};

/**
 * A file's bytes for {@link SiteFileWriter.putBlobs}, with the hash they must have when the caller
 * knows it: bytes that hash otherwise are refused, and nothing is stored.
 */
export type NewBlob = {
  readonly data: Uint8Array;
  readonly mime: string;
  readonly hash?: string | undefined;
};

/** A Media item's asset for the first file {@link SiteFileWriter.putBlobs} stores. */
export type BlobAsset = Omit<NewAsset, "data" | "mime">;

/**
 * Writes a project's files through a connection of its own, for the storage writer thread (R13b,
 * ADR 0013): imports, pasted and downloaded files, which it hashes and writes off the main thread,
 * and the clean-up as a site closes. The main process's store waits its turn at the store gate
 * meanwhile. Nothing of these is written on the main thread, not even an asset row, whose commit
 * would wait for the disk there.
 *
 * The file must be one the main process has opened and checked already: this opens it as it is,
 * without checking it again, and it checks only that it's a Webforge project, not its format.
 *
 * So it writes only what every format keeps the same way, and skips what
 * `ProjectStore.#write` adds (refusing a read-only file, migrating it, `beforeFormatChange`): rows
 * of `blobs` and `assets`, and the content fingerprint `stamped` records with them, and nothing
 * else (#1992; a test holds it). A write to any other table, or of a row whose shape a format
 * changes, goes through `ProjectStore` instead, or first changes this rule.
 */
export class SiteFileWriter {
  readonly #db: Database.Database;

  private constructor(db: Database.Database) {
    this.#db = db;
  }

  /** Opens the project at `path` for writing. */
  static open(path: string): SiteFileWriter {
    const db = connect(path);
    try {
      if (db.pragma("application_id", { simple: true }) !== APPLICATION_ID) {
        throw new ProjectFileError("not-a-project", "The database is not a Webforge project");
      }
      configureWrites(db);
      return new SiteFileWriter(db);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  /**
   * Stores imported files' original bytes, unmodified (X2), and records each as a Media item's
   * asset, in one transaction that records the content fingerprint (#295), as
   * `ProjectStore.putAsset` does: all or none, in the order given. Gives the bytes' hashes: each
   * file's `hash`, when the caller has it already (the storage writer hashes while it prepares an
   * import, before it may write). A new site's template images go in at once (#1852): each
   * commit flushes the file, and on Windows a flush now and then waits a second or more.
   */
  putAll(assets: readonly { readonly asset: NewAsset; readonly hash?: string }[]): string[] {
    return stamped(this.#db, () => {
      const insert = this.#db.prepare(INSERT_BLOB);
      return assets.map(({ asset, hash = sha256(asset.data) }) => {
        insert.run(...blobRow(hash, asset.mime, asset.data));
        this.#upsertAsset(asset, hash);
        return hash;
      });
    });
  }

  /**
   * Stores files' bytes, all or none, and gives their hashes in order: a pasted Media item's,
   * with its asset when `asset` says it's the site's first copy of it, or files the site's code
   * downloaded (3.9). Bytes the file has already are kept as they are. Throws, storing nothing,
   * when a file's bytes don't have the hash it expects: an asset would name bytes that aren't its
   * item's.
   */
  putBlobs(blobs: readonly NewBlob[], asset?: BlobAsset): string[] {
    return stamped(this.#db, () => {
      const insert = this.#db.prepare(INSERT_BLOB);
      const hashes = blobs.map(({ data, mime, hash: expected }) => {
        const hash = sha256(data);
        if (expected !== undefined && hash !== expected) {
          throw new StoreWriteError("bytes-mismatch", "A file's bytes are not the ones expected");
        }
        insert.run(...blobRow(hash, mime, data));
        return hash;
      });
      const [first] = blobs;
      const [hash] = hashes;
      if (asset !== undefined && first !== undefined && hash !== undefined) {
        this.#upsertAsset({ ...asset, mime: first.mime }, hash);
      }
      return hashes;
    });
  }

  /**
   * Cleans the file up as its site closes: garbage collection (`blob-reach.ts`' `collectGarbage`),
   * then, when that removed something or the site was `edited`, a VACUUM once enough of the file
   * is free and the file is small enough to rewrite quickly ({@link VACUUM_MAX_KEPT_BYTES}), which
   * gives the space back to the disk. Run it only once no undo step can bring a reference back, or
   * with what one can in `keep`, with the file to itself: the VACUUM rewrites the whole file. With
   * nothing to remove and no edit it writes nothing, however much is free, so a site opened and
   * closed unedited stays as it was (#661). Version History's Clean up asks for
   * `vacuum: "always"` (see {@link CleanUpOptions}).
   */
  cleanUp({ keep = [], vacuum = "bounded", edited = false }: CleanUpOptions = {}): CleanUpReport {
    const kept = new Set(keep);
    const removed = stamped(this.#db, () => collectGarbage(this.#db, kept));
    const { fileBytes: size, freeBytes: free } = fileSpace(this.#db);
    const vacuumed =
      vacuum === "always"
        ? free > 0
        : (removed.blobs + removed.assets > 0 || edited) &&
          worthGivingBack(free, size) &&
          size - free <= VACUUM_MAX_KEPT_BYTES;
    // VACUUM keeps the header's fingerprint and application id, and writes the rows as they are.
    // It fails apart from the collection, which has committed by then: the caller can tell (#2255).
    if (vacuumed) {
      try {
        this.#db.exec("VACUUM");
      } catch (error) {
        throw new VacuumFailedError({ cause: error });
      }
    }
    return { ...removed, vacuumed, freedBytes: Math.max(0, size - fileSpace(this.#db).fileBytes) };
  }

  #upsertAsset(asset: Omit<NewAsset, "data">, hash: string): void {
    this.#db.prepare(UPSERT_ASSET).run(...assetRow(asset, hash));
  }

  /** Closes the connection. */
  close(): void {
    this.#db.close();
  }
}
