import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, openSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { connect } from "./connection.js";
import { stampContent } from "./content-check.js";
import { APPLICATION_ID, FORMAT_VERSION, SCHEMA } from "./schema.js";
import type { CreateStepTimer } from "./store-types.js";

/** Each step run as it is, untimed. */
const untimed: CreateStepTimer = (_step, run) => run();

/** A temporary name beside `path`, hidden, for a file written there before it's renamed into place. */
const tempPathFor = (path: string) => join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);

/**
 * Writes `path` with `write`, under a temporary name beside it renamed into place once written, so
 * `path` never holds half a file: a backup (`ProjectStore.backupTo`).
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
 * power going): `.<name>.<uuid>.tmp`, as {@link tempPathFor} names them. Nothing opens them.
 */
function leftoversOf(path: string): string[] {
  const prefix = `.${basename(path)}.`;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/;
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
 * Writes a new, empty project named `name` at `path`, replacing any file there (#986, out of
 * `ProjectStore.create`). It's built under a temporary name next to `path` and renamed into place,
 * so a crash never leaves a half-created project.
 *
 * Built with one flush (#1625). Nothing opens the temporary file but this, and a failure deletes
 * it, so while it's built it needs neither a journal nor a flush on every write (ADR 0003's one
 * exception): on Windows runners, those flushes and their journals now and then took seconds. In
 * this order:
 * 1. built in one transaction, with `journal_mode = OFF` and `synchronous = OFF` on this
 *    connection only;
 * 2. the connection closed;
 * 3. the file flushed (`fsyncSync`): from here, its bytes are on the disk;
 * 4. renamed into place, and on macOS and Linux its folder flushed, so the rename is kept too.
 *
 * Neither setting is stored in the file: the next connection to it writes with `configureWrites`'
 * `DELETE` and `FULL`, as every connection does. A file a create left behind (stopped before its
 * rename) is deleted by the next create of the same site.
 */
export function createProjectFile(
  path: string,
  name: string,
  timed: CreateStepTimer = untimed,
): void {
  for (const leftover of leftoversOf(path)) {
    rmSync(leftover, { force: true });
  }
  const tempPath = tempPathFor(path);
  try {
    timed("make the file", () => {
      const db = connect(tempPath, { create: true });
      try {
        // Not `configureWrites`: no journal, and no flush until the whole file is written.
        db.pragma("journal_mode = OFF");
        db.pragma("synchronous = OFF");
        const meta = {
          format_version: String(FORMAT_VERSION),
          project_id: randomUUID(),
          name: name,
          created_at: new Date().toISOString(),
        };
        db.transaction(() => {
          db.pragma(`application_id = ${APPLICATION_ID}`);
          for (const statement of SCHEMA) {
            db.exec(statement);
          }
          const insert = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)");
          for (const [key, value] of Object.entries(meta)) {
            insert.run(key, value);
          }
          stampContent(db);
        })();
      } finally {
        db.close();
      }
    });
    timed("flush the new file", () => flushFile(tempPath));
    timed("move into place", () => {
      renameSync(tempPath, path);
      flushFolderOf(path);
    });
  } catch (error) {
    // With no journal, a failed build can't be rolled back: the whole file goes.
    rmSync(tempPath, { force: true });
    throw error;
  }
}
