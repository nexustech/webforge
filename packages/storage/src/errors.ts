import { WebforgeError } from "@webforge/errors";

/**
 * Why a file could not be opened as a Webforge project.
 * - `not-found`: no file at the path.
 * - `not-a-project`: not an SQLite database, or one that another program made.
 * - `corrupt`: a Webforge project that fails SQLite's integrity check.
 * - `unexpected-schema`: tables, indexes, triggers or metadata that this format version doesn't
 *   define; treated as untrusted and never opened.
 * - `newer-format`: saved by a newer Webforge. `ProjectStore.open` now opens such files read-only
 *   instead (`info.newerFormat`); the code stays until the app's IPC reports read-only sites.
 * - `older-format`: its site saved by a prerelease before the site format's floor (5.53), which the
 *   app refuses as it opens, writing nothing.
 */
export type ProjectFileErrorCode =
  | "not-found"
  | "not-a-project"
  | "corrupt"
  | "unexpected-schema"
  | "newer-format"
  | "older-format";

/** A `.wforge` file that cannot be opened. The message is for developers; `code` says what. */
export class ProjectFileError extends WebforgeError<ProjectFileErrorCode> {
  override readonly name = "ProjectFileError";

  constructor(code: ProjectFileErrorCode, message: string, options?: ErrorOptions) {
    super(code, message, options);
  }
}

/** A write to a project opened read-only: on request, or because a newer Webforge saved it. */
export class ReadOnlyProjectError extends WebforgeError<"read-only"> {
  override readonly name = "ReadOnlyProjectError";

  constructor() {
    super("read-only", "The project is open read-only");
  }
}

/**
 * Why a write to a project stopped, when the file isn't damaged (#1974):
 * - `unfinished-file`: a new site's file still has a journal beside it, so it isn't finished and
 *   isn't moved into place.
 * - `version-part-gone`: a version would name a stored part the file no longer has, such as one
 *   dropped while a publish ran from documents read earlier.
 * - `bytes-mismatch`: a file's bytes don't have the hash its caller gave.
 */
export type StoreWriteErrorCode = "unfinished-file" | "version-part-gone" | "bytes-mismatch";

/** A write that stopped, storing nothing, with the file as it was. `code` says why. */
export class StoreWriteError extends WebforgeError<StoreWriteErrorCode> {
  override readonly name = "StoreWriteError";

  constructor(code: StoreWriteErrorCode, message: string, options?: ErrorOptions) {
    super(code, message, options);
  }
}

/**
 * A clean-up whose collection committed, and whose VACUUM then failed, such as on a full disk
 * (#2255): what it collected is gone, but the space wasn't given back. Unlike a
 * {@link StoreWriteError}, the file changed.
 */
export class VacuumFailedError extends WebforgeError<"vacuum-failed"> {
  override readonly name = "VacuumFailedError";

  constructor(options?: ErrorOptions) {
    super("vacuum-failed", "The clean-up's VACUUM failed after its collection", options);
  }
}
