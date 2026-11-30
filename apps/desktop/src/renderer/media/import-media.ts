import { t } from "@webforge/i18n";
import type { MediaMeta } from "@webforge/model";
import {
  MAX_IMPORT_REQUEST_BYTES,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_FILES,
  type MediaApi,
} from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import { reportFailure } from "../log.js";
import { siteSession } from "../storage/index.js";

/** The parts of a dropped `File` the import reads. */
export type DroppedFileLike = Pick<File, "name" | "size" | "arrayBuffer">;

type Rejected = Extract<MediaImportResult, { status: "imported" }>["rejected"][number];

/** How far an import has got: files done, of all those dropped. */
export type ImportProgress = { readonly done: number; readonly total: number };

/** What a drop's import can be told and asked (#1745). */
export type ImportOptions = {
  /** Called as files are done, so the count can show. */
  readonly onProgress?: (progress: ImportProgress) => void;
  /** Stops it before the next request; what came in so far comes back. */
  readonly signal?: AbortSignal;
};

/**
 * About how many steps a drop's count moves in (#1745): a request each, so a drop of 20 goes one
 * file at a time and one of 200 ten at a time. A request costs about 3 ms of its own (200 photos
 * took 3.8 s one at a time against 3.2 s in fifties), so 20 keep it to some 60 ms.
 */
const PROGRESS_STEPS = 20;

/** How many files a request takes, for a drop of `total`: at least 1, at most 50. */
const filesPerRequest = (total: number) =>
  Math.min(MAX_MEDIA_FILES, Math.max(1, Math.ceil(total / PROGRESS_STEPS)));

/**
 * Groups files into requests the main process takes: at most 100 MB and `most` files each (50 at
 * most).
 */
function batches(
  files: readonly DroppedFileLike[],
  most: number = MAX_MEDIA_FILES,
): DroppedFileLike[][] {
  const groups: DroppedFileLike[][] = [];
  let current: DroppedFileLike[] = [];
  let bytes = 0;
  for (const file of files) {
    if (
      current.length > 0 &&
      (bytes + file.size > MAX_IMPORT_REQUEST_BYTES || current.length >= most)
    ) {
      groups.push(current);
      current = [];
      bytes = 0;
    }
    current.push(file);
    bytes += file.size;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/**
 * Imports files dropped on the Media panel. They go to the main process in batches, each read only
 * when it is sent, so a large drop never sits in memory at once; a file over 50 MB isn't read at
 * all. The results come back as one import. `count` says how many of a larger drop came before
 * these, for its progress.
 */
export async function importDroppedFiles(
  files: readonly DroppedFileLike[],
  media: Pick<MediaApi, "import">,
  { onProgress, signal }: ImportOptions = {},
  count: ImportProgress = { done: 0, total: files.length },
): Promise<MediaImportResult> {
  const items: MediaMeta[] = [];
  const rejected: Rejected[] = files
    .filter((file) => file.size > MAX_MEDIA_BYTES)
    .map((file) => ({ fileName: file.name, reason: "too-large" }));
  let done = count.done + rejected.length;
  const most = filesPerRequest(count.total);
  for (const group of batches(
    files.filter((file) => file.size <= MAX_MEDIA_BYTES),
    most,
  )) {
    if (signal?.aborted === true) break;
    const read = await Promise.all(
      group.map(async (file) => {
        try {
          return { fileName: file.name, data: new Uint8Array(await file.arrayBuffer()) };
        } catch {
          // A dropped folder, or a file gone since the drop.
          rejected.push({ fileName: file.name, reason: "unsupported" });
          return undefined;
        }
      }),
    );
    const payload = read.filter((file) => file !== undefined);
    if (payload.length > 0) {
      const result = await media.import(siteSession(), payload);
      if (result.status !== "imported") {
        return result;
      }
      items.push(...result.items);
      rejected.push(...result.rejected);
    }
    done += group.length;
    onProgress?.({ done, total: count.total });
  }
  return { status: "imported", items, rejected };
}

/**
 * Imports files dropped on the Media panel (R13b): those the operating system has paths for are
 * read by the main process, so their bytes never cross IPC; the rest (a file dragged from a web
 * page, say) are sent as bytes ({@link importDroppedFiles}). The results come back as one import.
 */
export async function importDrop(
  files: readonly File[],
  media: Pick<MediaApi, "import" | "importFiles">,
  options: ImportOptions = {},
): Promise<MediaImportResult> {
  const { onProgress, signal } = options;
  const items: MediaMeta[] = [];
  const rejected: Rejected[] = [];
  const withoutPath: File[] = [];
  const total = files.length;
  // A few files a request, so the count moves as they go in (#1745).
  const most = filesPerRequest(total);
  let done = 0;
  for (let start = 0; start < files.length; start += most) {
    if (signal?.aborted === true) break;
    const group = files.slice(start, start + most);
    const { result, withoutPath: left } = await media.importFiles(siteSession(), group);
    if (result.status !== "imported") {
      return result;
    }
    items.push(...result.items);
    rejected.push(...result.rejected);
    for (const index of left) {
      const file = group[index];
      if (file !== undefined) withoutPath.push(file);
    }
    // Those it had no path for are counted once they're sent.
    done += group.length - left.length;
    onProgress?.({ done, total });
  }
  if (withoutPath.length > 0 && signal?.aborted !== true) {
    const sent = await importDroppedFiles(withoutPath, media, options, { done, total });
    if (sent.status !== "imported") {
      return sent;
    }
    items.push(...sent.items);
    rejected.push(...sent.rejected);
  }
  return { status: "imported", items, rejected };
}

/** What a file that wasn't added says, by why. */
const REJECTED_MESSAGE = {
  "too-large": "site.media.rejected.tooLarge",
  unsupported: "site.media.rejected.unsupported",
  "not-text": "site.media.rejected.notText",
} as const;

/** What the user is told about files that weren't added, or about an import that failed. */
export function importMessages(result: MediaImportResult): string[] {
  switch (result.status) {
    case "canceled":
      return [];
    case "failed":
      return [
        result.reason === "read-only"
          ? t("site.media.failed.readOnly")
          : t("site.media.failed.unknown"),
      ];
    case "imported":
      return result.rejected.map(({ fileName, reason }) =>
        t(REJECTED_MESSAGE[reason], { name: fileName }),
      );
  }
}

/**
 * Runs an import (a drop, the Add dialog or Replace) and tells the user about anything left out.
 * Returns the items it brought, for the caller to add to Media or put in an item's place.
 */
export async function importItems(
  request: () => Promise<MediaImportResult>,
  notify: (message: string) => void,
): Promise<readonly MediaMeta[]> {
  let result: MediaImportResult;
  try {
    result = await request();
  } catch (error) {
    reportFailure("media.import", error);
    result = { status: "failed", reason: "unknown" };
  }
  for (const message of importMessages(result)) notify(message);
  return result.status === "imported" ? result.items : [];
}
