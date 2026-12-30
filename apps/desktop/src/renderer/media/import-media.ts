import { formatList, plural, refusal, t } from "@webforge/i18n";
import type { MediaMeta } from "@webforge/model";
import {
  type ChangedImage,
  MAX_IMPORT_REQUEST_BYTES,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_FILES,
  type MediaApi,
  type MediaWanted,
  type RejectedFile,
} from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import type { HelpTopic } from "../help/index.js";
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
      readonly changed?: readonly ChangedImage[];
      readonly reason: Failure;
    };

/** What a drop's requests have brought so far, added up as each answers. */
type SoFar = {
  readonly items: MediaMeta[];
  readonly rejected: RejectedFile[];
  readonly changed: ChangedImage[];
};

const nothingYet = (): SoFar => ({ items: [], rejected: [], changed: [] });

/** Adds what a request brought to what came before it. */
function addTo(sum: SoFar, latest: Extract<DropImportResult, { items: unknown }>): void {
  sum.items.push(...latest.items);
  sum.rejected.push(...latest.rejected);
  sum.changed.push(...(latest.changed ?? []));
}

/** What was brought, as a result has it: `changed` left out when it's empty, as main leaves it. */
const brought = ({ items, rejected, changed }: SoFar) => ({
  items,
  rejected,
  ...(changed.length === 0 ? {} : { changed }),
});

/** The result of a drop's import with `sum` so far, given the latest request's. */
const soFar = (
  sum: SoFar,
  latest: Extract<MediaImportResult, { status: "failed" | "canceled" }>,
): DropImportResult =>
  sum.items.length === 0 || latest.status === "canceled"
    ? latest
    : { status: "partly", ...brought(sum), reason: latest.reason };

/** A request's answer, or `failed` when it couldn't be asked: what came in before it stays. */
const answerOf = async <Answer>(request: Promise<Answer>, failed: Answer): Promise<Answer> => {
  try {
    return await request;
  } catch (error) {
    reportFailure("media.import", error);
    return failed;
  }
};
const NOT_ASKED: MediaImportResult = { status: "failed", reason: "unknown" };

/** What a drop's import can be told and asked (#1745). */
export type ImportOptions = {
  /** Called as files are done, so the count can show. */
  readonly onProgress?: (progress: ImportProgress) => void;
  /** Stops it before the next request; what came in so far comes back. */
  readonly signal?: AbortSignal;
  /**
   * The operation every request is part of (A14, #2861), one after another, so main can be asked to
   * stop the one under way (`cancelImport`); a new one without it.
   */
  readonly operationId?: string;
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
  { onProgress, signal, operationId = crypto.randomUUID() }: ImportOptions = {},
  count: ImportProgress = { done: 0, total: files.length },
): Promise<DropImportResult> {
  const stopped = () => signal?.aborted === true;
  const sum = nothingYet();
  const { rejected } = sum;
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
    if (stopped()) break;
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
    // Cancel pressed while they were read: main has nothing under way to stop.
    if (stopped()) break;
    const payload = read.filter((file) => file !== undefined);
    if (payload.length > 0) {
      const result = await answerOf(media.import(siteSession(), operationId, payload), NOT_ASKED);
      if (result.status !== "imported") {
        return soFar(sum, result);
      }
      addTo(sum, result);
      // Only what came in is counted, so the count and the end agree.
      done += result.items.length;
      onProgress?.({ done, total: count.total });
    }
  }
  // Stopped, those it never reached aren't said; otherwise every one is.
  reached(stopped() ? sentUpTo : files.length);
  return { status: "imported", ...brought(sum) };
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
  const { onProgress, signal, operationId = crypto.randomUUID() } = options;
  const sum = nothingYet();
  const withoutPath: File[] = [];
  const total = files.length;
  // A few files a request, so the count moves as they go in (#1745).
  const most = filesPerRequest(total);
  let done = 0;
  for (let start = 0; start < files.length; start += most) {
    if (signal?.aborted === true) break;
    const group = files.slice(start, start + most);
    const { result, withoutPath: left } = await answerOf(
      media.importFiles(siteSession(), operationId, group),
      { result: NOT_ASKED, withoutPath: [] },
    );
    if (result.status !== "imported") {
      return soFar(sum, result);
    }
    addTo(sum, result);
    for (const index of left) {
      const file = group[index];
      if (file !== undefined) withoutPath.push(file);
    }
    // Only what came in is counted; those it had no path for, once they're sent.
    done += result.items.length;
    onProgress?.({ done, total });
  }
  if (withoutPath.length > 0 && signal?.aborted !== true) {
    const sent = await importDroppedFiles(
      withoutPath,
      media,
      { ...options, operationId },
      { done, total },
    );
    if (sent.status === "failed" || sent.status === "canceled") {
      return soFar(sum, sent);
    }
    addTo(sum, sent);
    if (sent.status === "partly") {
      return { status: "partly", ...brought(sum), reason: sent.reason };
    }
  }
  return { status: "imported", ...brought(sum) };
}

/** What a file that wasn't added says, by why; the HEIC ones are said together ({@link heicNotice}). */
const REJECTED_MESSAGE = {
  "too-large": "site.media.rejected.tooLarge",
  "too-thin": "site.media.rejected.tooThin",
  "not-text": "site.media.rejected.notText",
  "not-image": "site.media.rejected.notImage",
  "not-file": "site.media.rejected.notFile",
  animated: "site.media.rejected.animated",
  unreadable: "site.media.rejected.unreadable",
  "too-heavy": "site.media.rejected.tooHeavy",
  "not-converted": "site.media.rejected.notConverted",
} as const satisfies Partial<Record<RejectedFile["reason"], string>>;

/** The same for one Media can't take, by the kind wanted: each names only what can go there. */
const UNSUPPORTED_MESSAGE = {
  any: "site.media.rejected.unsupported",
  image: "site.media.rejected.unsupported.image",
  file: "site.media.rejected.unsupported.file",
} as const satisfies Record<MediaWanted["kind"], string>;

/** What a failed import says, by why. */
const failureMessage = (reason: Failure) =>
  reason === "read-only" ? refusal("site.media.failed.readOnly") : t("site.media.failed.unknown");

/** A notice of something left out: what it says, and its button that opens Help, if it has one. */
type LeftOutNotice = { readonly message: string; readonly action?: NoticeAction };

/**
 * What the person is told of the HEIC files an import left out (#2964), all in one notice, as a
 * phone's photos come many at a time; nothing when there were none.
 */
function heicNotice(rejected: readonly RejectedFile[]): LeftOutNotice[] {
  const [first, ...more] = rejected.filter(({ reason }) => reason === "heic");
  if (first === undefined) return [];
  const message =
    more.length === 0
      ? t("site.media.rejected.heic", { name: first.fileName })
      : plural("site.media.rejected.heic.several", more.length + 1);
  return [{ message, action: { label: t("site.media.showHeicHelp"), help: "media.heic" } }];
}

/**
 * What the user is told about files that weren't added, and about an import that failed: in groups,
 * each lying behind the next. Other files are behind the HEIC ones, and why the rest didn't come in is
 * in front. `kind` is what was asked for: a drop and a paste take any.
 */
function leftOutNotices(
  result: DropImportResult,
  kind: MediaWanted["kind"] = "any",
): LeftOutNotice[][] {
  switch (result.status) {
    case "canceled":
      return [];
    case "failed":
      return [[{ message: failureMessage(result.reason) }]];
    case "imported":
    case "partly":
      return [
        result.rejected.flatMap(({ fileName, reason }) =>
          reason === "heic"
            ? []
            : {
                message: t(
                  reason === "unsupported" ? UNSUPPORTED_MESSAGE[kind] : REJECTED_MESSAGE[reason],
                  { name: fileName },
                ),
              },
        ),
        heicNotice(result.rejected),
        result.status === "partly" ? [{ message: failureMessage(result.reason) }] : [],
      ];
  }
}

/** How many pictures a notice names, before "and 3 more". */
const NAMED = 5;

/** `pictures`' names as a list, the first {@link NAMED} of them. */
const namesOf = (pictures: readonly ChangedImage[]) =>
  formatList(
    pictures.slice(0, NAMED).map(({ fileName }) => t("history.namedItem", { name: fileName })),
    { more: Math.max(0, pictures.length - NAMED) },
  );

/** What a type of picture is called. */
const TYPE_NAMES = { "image/jpeg": "JPEG", "image/png": "PNG" } as const;

/**
 * What the person is told of the pictures changed as they were added (#2861), all in one notice;
 * nothing when none were.
 */
export function changedMessage(changed: readonly ChangedImage[] = []): string | undefined {
  const [first] = changed;
  if (first === undefined) return undefined;
  if (changed.length === 1) {
    const { fileName: name, type, size } = first;
    if (type !== undefined) {
      return t(size === undefined ? "site.media.changed.type" : "site.media.changed.typeAndSize", {
        name,
        type: TYPE_NAMES[type],
      });
    }
    return t(size === "tall" ? "site.media.changed.tall" : "site.media.changed.large", { name });
  }
  const smaller = changed.filter(({ size }) => size !== undefined);
  const converted = changed.filter(({ type }) => type !== undefined);
  return [
    plural("site.media.changed.several", changed.length),
    ...(smaller.length === 0 ? [] : [t("site.media.changed.smaller", { names: namesOf(smaller) })]),
    ...(converted.length === 0
      ? []
      : [t("site.media.changed.converted", { names: namesOf(converted) })]),
    ...(changed.some(({ size }) => size === "tall") ? [t("site.media.changed.crop")] : []),
  ].join(" ");
}

/** How long a notice of an import is in front: they name files, and say what to do. */
const IMPORT_NOTICE_MS = 10_000;

/** A notice's button, which opens Help at a topic. */
type NoticeAction = { readonly label: string; readonly help: HelpTopic };

/**
 * Shows the person a message: `importNotices`, or a stand-in for it in a test. `action`
 * names a Help topic, not what to run, so plain `toast` doesn't fit here: it would drop the button and
 * say nothing (#2964).
 */
export type Notify = (
  message: string,
  options?: {
    readonly duration: number;
    readonly action?: NoticeAction;
  },
) => void;

/**
 * Tells the person what an import left out, why it failed, and which pictures it changed. Notices lie
 * on one another with the last in front, which alone can be read, and their times run together. So
 * what was changed comes first, then each group of {@link leftOutNotices}, and each stays
 * {@link IMPORT_NOTICE_MS} longer than the group in front of it.
 */
export function tellImport(
  result: DropImportResult,
  notify: Notify,
  kind?: MediaWanted["kind"],
): void {
  const changed = "changed" in result ? changedMessage(result.changed) : undefined;
  const groups = [
    changed === undefined ? [] : [{ message: changed }],
    ...leftOutNotices(result, kind),
  ].filter((group) => group.length > 0);
  for (const [behind, group] of groups.entries()) {
    const duration = (groups.length - behind) * IMPORT_NOTICE_MS;
    for (const { message, ...action } of group) notify(message, { duration, ...action });
  }
}

/** What an import brought: its items, which of them were changed, and whether it brought them all. */
export type ImportOutcome = {
  readonly items: readonly MediaMeta[];
  readonly changed: readonly ChangedImage[];
  readonly complete: boolean;
};

/** What an import that failed, or was given nothing, brought. */
export const NOTHING_ADDED: ImportOutcome = { items: [], changed: [], complete: false };

/**
 * Runs an import (a drop, the Add dialog or Replace) and tells the user about anything left out or
 * changed.
 * Gives back the items it brought, for the caller to add to Media or put in an item's place, and
 * whether it brought all it was asked to: a drop whose later request failed keeps what came in.
 * `kind` is as for {@link importMessages}.
 */
export async function importOutcome(
  request: () => Promise<DropImportResult>,
  notify: Notify,
  kind?: MediaWanted["kind"],
): Promise<ImportOutcome> {
  let result: DropImportResult;
  try {
    result = await request();
  } catch (error) {
    reportFailure("media.import", error);
    result = { status: "failed", reason: "unknown" };
  }
  tellImport(result, notify, kind);
  return result.status === "imported" || result.status === "partly"
    ? {
        items: result.items,
        changed: result.changed ?? [],
        complete: result.status === "imported",
      }
    : NOTHING_ADDED;
}
