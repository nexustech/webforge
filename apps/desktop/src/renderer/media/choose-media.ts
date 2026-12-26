import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { MediaMeta } from "@webforge/model";
import type { ClipboardApi, ClipboardReadResult } from "../../shared/ipc/clipboard.js";
import type { ChangedImage, MediaApi, MediaWanted } from "../../shared/ipc/media.js";
import { runWithProgress } from "../editor/build-flow.js";
import { siteSession } from "../storage/index.js";
import {
  type ImportOutcome,
  type ImportProgress,
  importOutcome,
  NOTHING_ADDED,
  type Notify,
  quarterly,
} from "./import-media.js";

/**
 * Adds files to Media with the editor's one progress notice (#1745, #2748): after the editor's
 * one delay a notice counts the files that came in, *Adding to Media…*, with Cancel, which asks
 * `cancel` to stop. The notice is gone once the work answers; the caller says what came in.
 */
export async function addWithProgress<Added>(options: {
  readonly cancel: () => Promise<unknown>;
  readonly run: (onProgress: (progress: ImportProgress) => void) => Promise<Added>;
  /** What it comes to when `run` throws. */
  readonly failed: Added;
}): Promise<Added> {
  const { result, progress } = await runWithProgress<ImportProgress, Added>({
    working: t("site.media.adding"),
    describe: (reached) => t("site.media.adding.count", { ...reached }),
    cancelLabel: t("site.media.adding.cancel"),
    cancelling: t("site.media.adding.stopping"),
    cancel: options.cancel,
    // A screen reader is read the count as each quarter comes in, not for every file.
    run: (onProgress) => options.run(quarterly(onProgress)),
    failed: options.failed,
    failureKey: "media.import",
    after: LOADING_DELAY_MS,
  });
  toast.dismiss(progress);
  return result;
}

/** Files chosen in Media's dialog and added (#2748). */
export type ChosenFiles = {
  /** What came in, for the caller to add to Media or put in an item's place. */
  readonly items: readonly MediaMeta[];
  /** Which of them were made usable as they came in (#2861). */
  readonly changed: readonly ChangedImage[];
  /**
   * The notice's Cancel stopped it: what came in by then is in `items`, and the caller places
   * none of it, as nothing chosen was finished.
   */
  readonly stopped: boolean;
  /** How many files were chosen, as the notice counted them. */
  readonly total: number;
};

/** Main's calls that follow an import and stop it. */
type ImportCalls = Pick<MediaApi, "cancelImport" | "onImportProgress">;

/**
 * Runs `request` as an import operation of its own (A14): once main says files are coming in, and
 * not before, the progress notice counts them, and its Cancel stops the rest. `total` is how many
 * main counted, if any were.
 */
async function followImport<Result>(
  media: ImportCalls,
  request: (operationId: string) => Promise<Result>,
  failed: Result,
): Promise<{ readonly result: Result; readonly stopped: boolean; readonly total?: number }> {
  const operationId = crypto.randomUUID();
  const started = Promise.withResolvers<ImportProgress>();
  // The first count starts the notice; the notice's own count takes the rest.
  let counted: (progress: ImportProgress) => void = started.resolve;
  const stopListening = media.onImportProgress((id, progress) => {
    if (id === operationId) counted(progress);
  });
  try {
    const answer = request(operationId);
    // A dialog may be open until the first count: no notice over it, and none if nothing comes in.
    const first = await Promise.race([started.promise, answer.then(() => undefined)]);
    if (first === undefined) return { result: await answer, stopped: false };
    let stopped = false;
    const result = await addWithProgress({
      cancel: () => {
        stopped = true;
        return media.cancelImport(operationId);
      },
      run: (onProgress) => {
        counted = onProgress;
        onProgress(first);
        return answer;
      },
      failed,
    });
    return { result, stopped, total: first.total };
  } finally {
    stopListening();
  }
}

/**
 * Asks for the files `wanted` with Media's dialog and adds them (#2748), with the notice and Cancel
 * of {@link followImport}. Anything left out or changed is told with `notify`, as for a drop.
 */
export async function chooseAndImport(
  media: Pick<MediaApi, "choose"> & ImportCalls,
  notify: Notify,
  wanted: MediaWanted,
): Promise<ChosenFiles> {
  const { result, stopped, total } = await followImport<ImportOutcome>(
    media,
    (operationId) =>
      importOutcome(() => media.choose(siteSession(), operationId, wanted), notify, wanted.kind),
    NOTHING_ADDED,
  );
  const { items, changed } = result;
  return { items, changed, stopped, total: total ?? items.length };
}

/**
 * `clipboard` as a paste reads it (#2861): image files, or a large image, being added show the
 * notice and Cancel of {@link followImport}. Stopped, what came in by then stays, as a drop's does.
 */
export const readWithNotice =
  (clipboard: Pick<ClipboardApi, "read">, media: ImportCalls): PasteSource["read"] =>
  async () => {
    const { result, stopped, total } = await followImport<ClipboardReadResult>(
      media,
      (operationId) => clipboard.read(siteSession(), operationId),
      { status: "failed", reason: "unknown" },
    );
    return stopped && total !== undefined && result.status === "media"
      ? { ...result, stoppedOf: total }
      : result;
  };

/**
 * What a paste reads: as main answers, with how many files or images there were (`stoppedOf`) when
 * Cancel stopped it partway.
 */
export type PasteRead =
  | Exclude<ClipboardReadResult, { status: "media" }>
  | (Extract<ClipboardReadResult, { status: "media" }> & { readonly stoppedOf?: number });

/** Where a paste comes from: what the clipboard holds, its images stored in the open site. */
export type PasteSource = { read(): Promise<PasteRead> };

/**
 * The Undo notice of files chosen, or dropped, that stopped partway: "Added 2 of 5 to Media", or
 * none. A drop passes its own files in the same shape.
 */
export function addedSomeNotice(
  added: Pick<ChosenFiles, "items" | "stopped" | "total">,
): string | undefined {
  // Stopped once all of them were in, nothing was left out: the usual notice says so.
  return added.stopped && added.items.length > 0 && added.items.length < added.total
    ? t("site.media.addedSome", { done: added.items.length, total: added.total })
    : undefined;
}
