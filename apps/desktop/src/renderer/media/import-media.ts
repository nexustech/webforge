import { refusal, t } from "@webforge/i18n";
import type { MediaMeta } from "@webforge/model";
import {
  MAX_IMPORT_REQUEST_BYTES,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_FILES,
  type MediaApi,
  type MediaWanted,
  type RejectedFile,
} from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import { reportFailure } from "../log.js";
import { siteSession } from "../storage/index.js";

/** The parts of a dropped `File` the import reads. */
export type DroppedFileLike = Pick<File, "name" | "size" | "arrayBuffer">;

/** How far an import has got: files that came into Media, of all those dropped. */
export type ImportProgress = { readonly done: number; readonly total: number };

type Failure = Extract<MediaImportResult, { status: "failed" }>["reason"];

/**
 * A drop's import (#1745): Media's own result, or, when a later request fails, what came in before
 * it with why the rest didn't. What came in stays: it was counted as it went in.
 */
export type DropImportResult =
  | MediaImportResult
  | {
      readonly status: "partly";
      readonly items: readonly MediaMeta[];
      readonly rejected: readonly RejectedFile[];
      readonly reason: Failure;
    };

/** The result of a drop's import with `items` and `rejected` so far, given the latest request's. */
const soFar = (
  items: readonly MediaMeta[],
  rejected: readonly RejectedFile[],
  latest: Extract<MediaImportResult, { status: "failed" | "canceled" }>,
): DropImportResult =>
  items.length === 0 || latest.status === "canceled"
    ? latest
    : { status: "partly", items, rejected, reason: latest.reason };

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

/** How long the count may go unsaid while files come in. */
const PROGRESS_QUIET_MS = 2_000;

/**
 * `report`, called only as the count passes each quarter of the drop or {@link PROGRESS_QUIET_MS}
 * after it was last said, so a screen reader isn't read a number for every request (#1745).
 */
export function quarterly(
  report: (progress: ImportProgress) => void,
  now: () => number = () => performance.now(),
): (progress: ImportProgress) => void {
  let quarter = 0;
  let saidAt = now();
  return (progress) => {
    const reached = progress.total === 0 ? 4 : Math.floor((4 * progress.done) / progress.total);
    if (reached <= quarter && now() - saidAt < PROGRESS_QUIET_MS) return;
    quarter = Math.max(quarter, reached);
    saidAt = now();
    report(progress);
  };
}

/** How many files a request takes, for a drop of `total`: at least 1, at most 50. */
const filesPerRequest = (total: number) =>
  Math.min(MAX_MEDIA_FILES, Math.max(1, Math.ceil(total / PROGRESS_STEPS)));

/**
 * Groups files into requests the main process takes: at most 100 MB and `most` files each (50 at
 * most).
 */
function batches<F extends { readonly size: number }>(
  files: readonly F[],
  most: number = MAX_MEDIA_FILES,
): F[][] {
  const groups: F[][] = [];
  let current: F[] = [];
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
): Promise<DropImportResult> {
  const items: MediaMeta[] = [];
  const rejected: RejectedFile[] = [];
  // Each file by its place in the drop, never its name: two of the same name are two files, and
  // main may name one it adds differently (#1788).
  const placed = files.map((file, index) => ({ file, index, size: file.size }));
  // Files over 50 MB aren't read; each is said once the import reaches it (#1745).
  const tooLarge = (file: DroppedFileLike) => file.size > MAX_MEDIA_BYTES;
  const said = new Set<number>();
  const reached = (upTo: number) => {
    for (const { file, index } of placed.slice(0, upTo)) {
      if (tooLarge(file) && !said.has(index)) {
        said.add(index);
        rejected.push({ fileName: file.name, reason: "too-large" });
      }
    }
  };
  // Past the last file sent: where a stopped import reached.
  let sentUpTo = 0;
  let done = count.done;
  const most = filesPerRequest(count.total);
  for (const group of batches(
    placed.filter(({ file }) => !tooLarge(file)),
    most,
  )) {
    if (signal?.aborted === true) break;
    reached(group[0]?.index ?? 0);
    sentUpTo = (group.at(-1)?.index ?? 0) + 1;
    const read = await Promise.all(
      group.map(async ({ file }) => {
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
        return soFar(items, rejected, result);
      }
      items.push(...result.items);
      rejected.push(...result.rejected);
      // Only what came in is counted, so the count and the end agree.
      done += result.items.length;
      onProgress?.({ done, total: count.total });
    }
  }
  // Stopped, those it never reached aren't said; otherwise every one is.
  reached(signal?.aborted === true ? sentUpTo : files.length);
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
): Promise<DropImportResult> {
  const { onProgress, signal } = options;
  const items: MediaMeta[] = [];
  const rejected: RejectedFile[] = [];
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
      return soFar(items, rejected, result);
    }
    items.push(...result.items);
    rejected.push(...result.rejected);
    for (const index of left) {
      const file = group[index];
      if (file !== undefined) withoutPath.push(file);
    }
    // Only what came in is counted; those it had no path for, once they're sent.
    done += result.items.length;
    onProgress?.({ done, total });
  }
  if (withoutPath.length > 0 && signal?.aborted !== true) {
    const sent = await importDroppedFiles(withoutPath, media, options, { done, total });
    if (sent.status === "failed" || sent.status === "canceled") {
      return soFar(items, rejected, sent);
    }
    items.push(...sent.items);
    rejected.push(...sent.rejected);
    if (sent.status === "partly") {
      return { status: "partly", items, rejected, reason: sent.reason };
    }
  }
  return { status: "imported", items, rejected };
}

/** What a file that wasn't added says, by why. */
const REJECTED_MESSAGE = {
  "too-large": "site.media.rejected.tooLarge",
  "not-text": "site.media.rejected.notText",
  "not-image": "site.media.rejected.notImage",
  "not-file": "site.media.rejected.notFile",
} as const;

/** The same for one Media can't take, by the kind wanted: each names only what can go there. */
const UNSUPPORTED_MESSAGE = {
  any: "site.media.rejected.unsupported",
  image: "site.media.rejected.unsupported.image",
  file: "site.media.rejected.unsupported.file",
} as const satisfies Record<MediaWanted["kind"], string>;

/** What a failed import says, by why. */
const failureMessage = (reason: Failure) =>
  reason === "read-only" ? refusal("site.media.failed.readOnly") : t("site.media.failed.unknown");

/**
 * What the user is told about files that weren't added, or about an import that failed. `kind` is
 * what was asked for: a drop and a paste take any.
 */
export function importMessages(
  result: DropImportResult,
  kind: MediaWanted["kind"] = "any",
): string[] {
  switch (result.status) {
    case "canceled":
      return [];
    case "failed":
      return [failureMessage(result.reason)];
    case "imported":
    case "partly":
      return [
        ...result.rejected.map(({ fileName, reason }) =>
          t(reason === "unsupported" ? UNSUPPORTED_MESSAGE[kind] : REJECTED_MESSAGE[reason], {
            name: fileName,
          }),
        ),
        ...(result.status === "partly" ? [failureMessage(result.reason)] : []),
      ];
  }
}

/**
 * Runs an import (a drop, the Add dialog or Replace) and tells the user about anything left out.
 * Gives back the items it brought, for the caller to add to Media or put in an item's place, and
 * whether it brought all it was asked to: a drop whose later request failed keeps what came in.
 * `kind` is as for {@link importMessages}.
 */
export async function importOutcome(
  request: () => Promise<DropImportResult>,
  notify: (message: string) => void,
  kind?: MediaWanted["kind"],
): Promise<{ readonly items: readonly MediaMeta[]; readonly complete: boolean }> {
  let result: DropImportResult;
  try {
    result = await request();
  } catch (error) {
    reportFailure("media.import", error);
    result = { status: "failed", reason: "unknown" };
  }
  for (const message of importMessages(result, kind)) notify(message);
  return result.status === "imported" || result.status === "partly"
    ? { items: result.items, complete: result.status === "imported" }
    : { items: [], complete: false };
}
