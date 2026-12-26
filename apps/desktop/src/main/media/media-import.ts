import { basename } from "node:path";
import { type MediaId, type MediaMeta, mediaNameFor, newId } from "@webforge/model";
import { type ChangedImage, MAX_MEDIA_FILES, type RejectedFile } from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import type { SessionSite } from "../session-site.js";
import type { ImportFileResult } from "../site/site-import.js";

/**
 * A file to import: one the main process found (chosen in the dialog, dropped, or copied in the
 * file manager), by its path, or bytes (a pasted image; `undefined` when it was too large to read).
 */
export type ImportFile =
  | { readonly fileName: string; readonly path: string }
  | { readonly fileName: string; readonly data: Uint8Array | undefined };

/** Why an import stopped: no site, a read-only site, or a write error. */
type ImportFailure = Extract<ImportFileResult, { status: "failed" }>;

/**
 * An import in progress: files are added one at a time, and the storage writer reads, checks and
 * stores each, off the main thread (R13b). Each file's original bytes are stored in the open site
 * (F-ED-5, X2), but for a picture a site can't use as it is (#2861), and described as a Media item. Files Media doesn't take are
 * listed as rejected; the rest are still imported. The items' names are unique within this
 * import; the renderer makes them unique within the site when it adds them.
 */
function createMediaImport(
  session: Pick<SessionSite, "importFile">,
  {
    createId = () => newId("media"),
    kind,
    signal,
  }: Pick<ImportMediaOptions, "createId" | "kind" | "signal">,
) {
  const items: MediaMeta[] = [];
  const rejected: RejectedFile[] = [];
  const changed: ChangedImage[] = [];
  const options = { ...(kind && { kind }), ...(signal && { signal }) };
  return {
    /** Imports one file; gives why the import has to stop, if it does. One file at a time. */
    async add(file: ImportFile): Promise<ImportFailure | undefined> {
      const { fileName } = file;
      if ("data" in file && file.data === undefined) {
        rejected.push({ fileName, reason: "too-large" });
        return undefined;
      }
      const id = createId();
      const result = await session.importFile(
        id,
        fileName,
        "path" in file ? { path: file.path } : { data: file.data ?? new Uint8Array() },
        options,
      );
      switch (result.status) {
        case "failed":
          return result;
        case "skipped":
          // A folder, or a file that is gone: not one Media takes.
          rejected.push({ fileName, reason: "unsupported" });
          return undefined;
        case "rejected":
          rejected.push({ fileName, reason: result.reason });
          return undefined;
        case "canceled":
          return undefined;
      }
      const { media, conversion } = result;
      if (conversion !== undefined) {
        const { type, printColours, size } = conversion.why;
        changed.push({
          id,
          fileName,
          ...(type ? { type: conversion.mimeType } : {}),
          ...(printColours === undefined ? {} : { printColours }),
          ...(size === undefined ? {} : { size }),
        });
      }
      const base = {
        id,
        hash: result.hash,
        name: mediaNameFor(
          result.fileName,
          media.kind,
          items.map((item) => item.name),
        ),
        fileName: result.fileName,
      };
      items.push(
        media.kind === "image"
          ? { ...base, ...media, alt: "" }
          : { ...base, ...media, size: result.size },
      );
      return undefined;
    },
    /** How many files came in so far: a file left out isn't counted. */
    imported(): number {
      return items.length;
    },
    /** What was imported and what wasn't. */
    result(): MediaImportResult {
      return {
        status: "imported",
        items: [...items],
        rejected: [...rejected],
        ...(changed.length === 0 ? {} : { changed: [...changed] }),
      };
    },
  };
}

/** How an import is followed and stopped (#2748): by the chooser's *Add…*, as its notice shows. */
export type ImportMediaOptions = {
  /** Makes each item's id: a test names them. */
  readonly createId?: () => MediaId;
  /** The only kind of file wanted (#2752); the others are listed as rejected. */
  readonly kind?: MediaMeta["kind"];
  /**
   * Told before the first file, then after each one, with how many of the files came in: one left
   * out isn't counted, so the count and the end agree, as a drop's do.
   */
  readonly onProgress?: (done: number, total: number) => void;
  /**
   * Stops a picture being converted (#2861), and before the next file: what came in by then is
   * still the answer, as `imported`.
   */
  readonly signal?: AbortSignal;
};

/** Imports `files`, one at a time; see {@link createMediaImport}. */
export async function importMediaFiles(
  session: Pick<SessionSite, "importFile">,
  files: readonly ImportFile[],
  options: ImportMediaOptions = {},
): Promise<MediaImportResult> {
  const running = createMediaImport(session, options);
  options.onProgress?.(0, files.length);
  for (const file of files) {
    if (options.signal?.aborted === true) break;
    const failed = await running.add(file);
    if (failed !== undefined) {
      return failed;
    }
    options.onProgress?.(running.imported(), files.length);
  }
  return running.result();
}

/**
 * Imports the files at `paths` (chosen in the dialog, or copied in the file manager and pasted), at
 * most {@link MAX_MEDIA_FILES}, one at a time: the storage writer reads each, so only one is ever
 * in memory, and none on the main thread (R13b). A folder or a missing file is listed as not taken;
 * the others are still imported.
 */
export function importFilesAt(
  session: Pick<SessionSite, "importFile">,
  paths: readonly string[],
  options?: Pick<ImportMediaOptions, "kind" | "onProgress" | "signal">,
): Promise<MediaImportResult> {
  return importMediaFiles(
    session,
    paths
      .slice(0, MAX_MEDIA_FILES)
      .map((path) => ({ fileName: basename(path).slice(0, 255) || "file", path })),
    options,
  );
}
