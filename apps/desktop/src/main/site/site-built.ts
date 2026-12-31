import type { FileIdentity } from "@webforge/storage";
import type { BuildSiteOutcome } from "../../shared/storage-writer-protocol.js";
import { recordSteps } from "../step-timings.js";

/**
 * A new site's file its thread couldn't build, under the name and code of the error it
 * met there (`SqliteError SQLITE_FULL`, `Error ENOSPC`), so the log names it as it did when main
 * built the file. Never the error's message, which may hold a path.
 */
class SiteBuildError extends Error {
  readonly code: string | undefined;

  constructor(message: string, writerCode: string | undefined) {
    super(message);
    const [name, code] = (writerCode ?? "").split(" ");
    this.name = name === undefined || name === "" ? "SiteBuildError" : name;
    this.code = code;
  }
}

/**
 * Goes on once a thread has built a new site's file, recording the steps it timed (#1560) under
 * their names, and answers which file it is (#3162). One that failed throws, as `message`, with the
 * thread's error code, so the log says what it said when main built the file.
 */
export function siteBuilt(built: BuildSiteOutcome, message: string): FileIdentity {
  if (built.status !== "built") throw new SiteBuildError(message, built.code);
  recordSteps(built.steps);
  return built.file;
}
