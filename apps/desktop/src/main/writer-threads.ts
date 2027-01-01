import { join } from "node:path";
import type { AppParts } from "./app-parts.js";
import type { CrashReporting } from "./diagnostics/crash-handlers.js";
import { createSiteReaders, type SiteReaders } from "./site/site-readers.js";
import { createStorageWriter, type StorageWriter } from "./storage-writer.js";

/** The threads that read and write sites' files off main, all running the storage writer's script. */
export type WriterThreads = {
  /** The open site's: imports are read, hashed and stored in it (R13b, ADR 0013). */
  readonly writer: StorageWriter;
  /** One for each site's ZIP, or version, opened as a new site (#2751, ADR 0029). */
  readonly siteReaders: SiteReaders;
};

/** Makes them; the crash of either kind becomes a local report under a name of its own (R3). */
export function createWriterThreads(
  parts: Pick<AppParts, "dir" | "startStorageWriter">,
  crashReports: Pick<CrashReporting, "reportThread">,
): WriterThreads {
  const writerNamed = (name: "storage-writer" | "site-reader") =>
    createStorageWriter(
      () => parts.startStorageWriter(join(parts.dir, "storage-writer.js")),
      (crash) => crashReports.reportThread(name, crash),
    );
  return {
    writer: writerNamed("storage-writer"),
    siteReaders: createSiteReaders(() => writerNamed("site-reader")),
  };
}
