import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import {
  type FileIdentity,
  fileIdentity,
  type ProjectStore,
  type StoredFormats,
} from "@webforge/storage";
import { appEvents } from "../shared/ipc/app.js";
import { copyContents } from "./copy-contents.js";
import { logFailure } from "./log.js";
import { sendEvent } from "./send-event.js";
import { siteFileId } from "./site/site-paths.js";

/**
 * A site's file kept as an older Webforge wrote it, before this one first wrote it in a newer
 * format (#1525, UC-2): `userData/backups/<projectId>/before-update-format-<n>-site-<m>.wforge`,
 * one for each site, by its id, so a moved or renamed file keeps it. Never pruned with the rolling
 * backups. Its formats, as the older Webforge wrote them, say which versions open it.
 */
export type KeptCopy = StoredFormats & {
  readonly path: string;
  /** When it was kept. */
  readonly keptAt: Date;
  /** Its size, in bytes. */
  readonly size: number;
};

/** The file couldn't be kept as it was, so the write that would change its format is refused. */
export class KeepCopyError extends Error {
  constructor(cause: unknown) {
    super("Webforge could not keep the site's file as it was before the update", { cause });
    this.name = "KeepCopyError";
  }
}

/**
 * `before-update-3f2a9c41b07e-format-2-site-22.wforge`: the kept copy, by the site file's path (a
 * short key of it) and the formats it holds. A file copied in Explorer or Finder keeps its site's
 * id, so the path keeps each copy's own (#1525).
 */
const KEPT_NAME = /^before-update-([0-9a-f]{12})-format-(\d+)-site-(\d+)\.wforge$/;

/** The short key of a site file's path that a kept copy is named by. */
function keptKey(sitePath: string): string {
  return siteFileId(sitePath).slice(0, 12);
}

/**
 * Lets the kept copy at `path`, if there is one, be replaced or deleted. Webforge 0.7.0 and before
 * kept a write-protected file's copy protected, which Windows refuses to do either to (#2468).
 */
function unprotect(path: string): void {
  if (existsSync(path)) chmodSync(path, 0o600);
}

/** A backup of a site, newest first in {@link Backups.list}. */
export type BackupInfo = {
  readonly path: string;
  /** When it was taken. */
  readonly takenAt: Date;
};

/** A backup put in place of a site's file: {@link Backups.restore}. */
export type Restored = {
  /** Where the site's own file is now; `undefined` when it had gone before the restore. */
  readonly aside: string | undefined;
  /**
   * Puts the site's own file back, if there was one, and deletes the restored copy, whose backup
   * stays in its folder: for one that won't open. Throws {@link NotPutBackError} when it can't, with
   * nothing deleted. A file another program has put there since is never touched.
   */
  undo(): void;
};

/** The site's own file couldn't be put back in its place (#3164): it's whole, at `path`. */
export class NotPutBackError extends Error {
  readonly path: string;
  constructor(path: string, cause: unknown) {
    super("Webforge could not put a site's file back after a restore", { cause });
    this.name = "NotPutBackError";
    this.path = path;
  }
}

/** Moves the file at `from` to `to`: `false` when there's none at `from`. */
function moved(from: string, to: string): boolean {
  try {
    renameSync(from, to);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** Deletes the copy of a backup at `path`, if it's there. Never throws: the backup is elsewhere. */
function discardCopy(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch (error) {
    logFailure("Webforge could not remove a copy of a backup", error);
  }
}

/** Moves the site's own file from `aside` back to `sitePath`. */
function putBack(aside: string, sitePath: string): void {
  try {
    renameSync(aside, sitePath);
  } catch (error) {
    throw new NotPutBackError(aside, error);
  }
}

/** Undoes a restore, whose copy was the file `placed`: see {@link Restored.undo}. */
function undoRestore(aside: string | undefined, sitePath: string, placed: FileIdentity): void {
  // Unknown on some network drives, where there's nothing to tell another file by: one is never
  // deleted there, only moved for the site's own.
  const known = placed !== undefined;
  const ours = known && fileIdentity(sitePath) === placed;
  if (aside === undefined) {
    if (ours) discardCopy(sitePath);
    return;
  }
  if (known && !ours && existsSync(sitePath))
    throw new NotPutBackError(aside, new Error("Another file has taken its place"));
  const restored = join(dirname(sitePath), `.${basename(sitePath)}.restored.tmp`);
  // Moved, not deleted, until the site's own file is back: nothing is deleted if that can't be.
  try {
    moved(sitePath, restored);
  } catch (error) {
    throw new NotPutBackError(aside, error);
  }
  try {
    putBack(aside, sitePath);
  } catch (error) {
    try {
      renameSync(restored, sitePath);
    } catch {
      // The copy of the backup stays under its temporary name; the backup itself is in its folder.
    }
    throw error;
  }
  discardCopy(restored);
}

/** Options of {@link createBackups}. */
export type BackupOptions = {
  /** `userData/backups`: one folder per site below it. */
  readonly root: string;
  /** How many backups to keep per site (F-SITE-6: "last N"). */
  readonly keep?: number;
  readonly now?: () => Date;
};

const KEEP = 5;
/** `20261020-153000-123.wforge`: UTC, sortable, safe on every file system. */
const BACKUP_NAME = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})\.wforge$/;
/** A backup that never finished (the app was killed while writing it). */
const UNFINISHED = /\.tmp$/;
const UNFINISHED_AGE_MS = 60 * 60 * 1_000;

function backupName(date: Date): string {
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}-` +
    `${pad(date.getUTCMilliseconds(), 3)}.wforge`
  );
}

function takenAt(name: string): Date | undefined {
  const match = BACKUP_NAME.exec(name);
  if (match === null) {
    return undefined;
  }
  const [, year, month, day, hours, minutes, seconds, ms] = match.map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day, hours, minutes, seconds, ms));
}

/** The finished backups of one folder, newest first. */
function backupsIn(folder: string): BackupInfo[] {
  if (!existsSync(folder)) {
    return [];
  }
  return readdirSync(folder)
    .flatMap((name): BackupInfo[] => {
      const date = takenAt(name);
      return date === undefined ? [] : [{ path: join(folder, name), takenAt: date }];
    })
    .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime());
}

/**
 * Rolling backups of open sites (F-SITE-6, 06 "Backups"): copies taken with SQLite's online backup
 * API into `userData/backups/<projectId>/<path key>/`, the last 5 kept per site file. Copies of a
 * `.wforge` share its project id, so the path key keeps each copy's backups apart. They are the
 * way back when a site file is damaged, e.g. torn by a sync client mid-save (ADR 0003 §4).
 */
export function createBackups(options: BackupOptions) {
  const keep = options.keep ?? KEEP;
  const now = options.now ?? (() => new Date());

  return {
    /** Backs up the open site at `sourcePath`, then deletes all but its newest backups. */
    async take(store: ProjectStore, sourcePath: string): Promise<BackupInfo> {
      const folder = join(options.root, store.info.projectId, siteFileId(sourcePath));
      mkdirSync(folder, { recursive: true });
      let date = now();
      // Two backups in the same millisecond (tests, a quick reopen) get distinct names.
      while (existsSync(join(folder, backupName(date)))) {
        date = new Date(date.getTime() + 1);
      }
      const path = join(folder, backupName(date));
      await store.backupTo(path);
      for (const old of backupsIn(folder).slice(keep)) {
        rmSync(old.path, { force: true });
      }
      for (const name of readdirSync(folder).filter((entry) => UNFINISHED.test(entry))) {
        const leftover = join(folder, name);
        if (date.getTime() - statSync(leftover).mtimeMs > UNFINISHED_AGE_MS) {
          rmSync(leftover, { force: true });
        }
      }
      return { path, takenAt: date };
    },

    /**
     * The backups of the site file at `sourcePath`, newest first, found without opening it. A
     * moved or renamed site finds none; its backups are still in the backups folder.
     */
    list(sourcePath: string): BackupInfo[] {
      if (!existsSync(options.root)) {
        return [];
      }
      const key = siteFileId(sourcePath);
      return readdirSync(options.root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((entry) => backupsIn(join(options.root, entry.name, key)))
        .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime());
    },

    /**
     * Keeps the site file at `sourcePath` as it is now, byte for byte, as the copy from before an
     * update (#1525), replacing the site's earlier one. Called before the first write that changes
     * the file's format, with the file whole between transactions. Copied under a temporary name
     * and renamed, so a failed copy leaves the earlier one. Never write-protected, though the site's
     * file may be: a later copy has to be able to replace it (#2468). Throws {@link KeepCopyError}
     * on failure: the write must not happen without it.
     */
    keepBeforeUpdate(sourcePath: string, projectId: string, formats: StoredFormats): KeptCopy {
      const { fileFormat, siteFormat } = formats;
      const folder = join(options.root, projectId);
      const key = keptKey(sourcePath);
      const name = `before-update-${key}-format-${fileFormat}-site-${siteFormat}.wforge`;
      const path = join(folder, name);
      const incoming = `${path}.tmp`;
      try {
        mkdirSync(folder, { recursive: true });
        // One cut short may still be there, protected as its site's file was.
        unprotect(incoming);
        rmSync(incoming, { force: true });
        // On main, synchronously, as the write waits for it anyway: a few hundred milliseconds
        // for a 400 MB site file (#1525's follow-up), up to half as long again as `copyFileSync`
        // (#2468). Once per site file and format change, so not worth a thread.
        copyContents(sourcePath, incoming);
        // Stamped when it was kept: a copy keeps the site file's own time on Windows and macOS.
        const keptAt = now();
        utimesSync(incoming, keptAt, keptAt);
        unprotect(path);
        renameSync(incoming, path);
        // This file's earlier copy goes; a copy of the same site under another path stays.
        for (const other of readdirSync(folder)) {
          if (other !== name && KEPT_NAME.exec(other)?.[1] === key) {
            unprotect(join(folder, other));
            rmSync(join(folder, other), { force: true });
          }
        }
        return { path, fileFormat, siteFormat, keptAt, size: statSync(path).size };
      } catch (error) {
        // A copy cut short by a full disk is no use, and takes the room it needs.
        rmSync(incoming, { force: true });
        throw new KeepCopyError(error);
      }
    },

    /**
     * The copy kept from before an update of the site with `projectId`, open at `sitePath`, if
     * there is one: the copy of that file, or else the site's newest, for a file moved or renamed
     * since its copy was kept.
     */
    keptBeforeUpdate(projectId: string, sitePath: string): KeptCopy | undefined {
      const folder = join(options.root, projectId);
      if (!existsSync(folder)) return undefined;
      const key = keptKey(sitePath);
      const kept = readdirSync(folder).flatMap((name): (KeptCopy & { key: string })[] => {
        const match = KEPT_NAME.exec(name);
        if (match === null) return [];
        const path = join(folder, name);
        const info = statSync(path);
        return [
          {
            key: match[1] ?? "",
            path,
            fileFormat: Number(match[2]),
            siteFormat: Number(match[3]),
            keptAt: info.mtime,
            size: info.size,
          },
        ];
      });
      const newest = kept.sort((a, b) => b.keptAt.getTime() - a.keptAt.getTime());
      const found = newest.find((copy) => copy.key === key) ?? newest[0];
      if (found === undefined) return undefined;
      const { key: _key, ...copy } = found;
      return copy;
    },

    /**
     * Puts `backup` in place of the site file at `sitePath`, which is damaged, or `refused`: this
     * version can't read it (#3164). That file is kept next to it as `<name> (damaged <date>).wforge`,
     * or `(before restoring <date>)`, never deleted, so nothing is lost if the backup turns out older
     * than hoped. With no file there any more, the backup just takes its place. The backup is copied under a temporary name first, so a failed copy leaves the
     * site's file where it was. Throws when it can't be done, the site's file back in its place, or
     * {@link NotPutBackError} when it couldn't be put back.
     */
    restore(backup: string, sitePath: string, why: "damaged" | "refused" = "damaged"): Restored {
      const extension = extname(sitePath);
      const stamp = backupName(now()).replace(/\.wforge$/, "");
      const label = why === "damaged" ? "damaged" : "before restoring";
      const aside = join(
        dirname(sitePath),
        `${basename(sitePath, extension)} (${label} ${stamp})${extension}`,
      );
      const incoming = join(dirname(sitePath), `.${basename(sitePath)}.restoring.tmp`);
      try {
        copyFileSync(backup, incoming);
      } catch (error) {
        discardCopy(incoming);
        throw error;
      }
      let kept: string | undefined;
      try {
        kept = moved(sitePath, aside) ? aside : undefined;
      } catch (error) {
        discardCopy(incoming);
        throw error;
      }
      try {
        renameSync(incoming, sitePath);
      } catch (error) {
        discardCopy(incoming);
        if (kept !== undefined) putBack(kept, sitePath);
        throw error;
      }
      const placed = fileIdentity(sitePath);
      return { aside: kept, undo: () => undoRestore(kept, sitePath, placed) };
    },
  };
}

/** See {@link createBackups}. */
export type Backups = ReturnType<typeof createBackups>;

/**
 * The copy kept of a site before an update changes its format, and saving it (#1525, UC-2): the
 * session's hook, which keeps the file and tells the window so it can offer to save it, and what
 * the site's calls find it with, with the running version that names its releases.
 */
export function createKeptCopies(
  backups: Backups,
  version: string,
  window: () => { readonly webContents: { send(channel: string): void } } | undefined,
) {
  return {
    backups,
    version,
    beforeFormatChange: (
      path: string,
      kept: { readonly projectId: string } & StoredFormats,
    ): void => {
      backups.keepBeforeUpdate(path, kept.projectId, kept);
      // The window offers to save it, once the change that waited for it is saved.
      sendEvent(window(), appEvents.copyKept);
    },
  };
}
