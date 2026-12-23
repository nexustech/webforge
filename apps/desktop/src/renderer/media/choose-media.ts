import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { MediaMeta } from "@webforge/model";
import type { MediaApi } from "../../shared/ipc/media.js";
import { runWithProgress } from "../editor/build-flow.js";
import { siteSession } from "../storage/index.js";
import { type ImportProgress, importOutcome, quarterly } from "./import-media.js";

/** What adding files to Media can come to: what came in, and whether all of it did. */
type Added = { readonly items: readonly MediaMeta[]; readonly complete: boolean };

/**
 * Adds files to Media with the editor's one progress notice (#1745, #2748): after the editor's
 * one delay a notice counts the files that came in, *Adding to Media…*, with Cancel, which asks
 * `cancel` to stop. The notice is gone once the work answers; the caller says what came in.
 */
export async function addWithProgress(options: {
  readonly cancel: () => Promise<unknown>;
  readonly run: (onProgress: (progress: ImportProgress) => void) => Promise<Added>;
}): Promise<Added> {
  const { result, progress } = await runWithProgress<ImportProgress, Added>({
    working: t("site.media.adding"),
    describe: (reached) => t("site.media.adding.count", { ...reached }),
    cancelLabel: t("site.media.adding.cancel"),
    cancelling: t("site.media.adding.stopping"),
    cancel: options.cancel,
    // A screen reader is read the count as each quarter comes in, not for every file.
    run: (onProgress) => options.run(quarterly(onProgress)),
    failed: { items: [], complete: false },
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
  /**
   * The notice's Cancel stopped it: what came in by then is in `items`, and the caller places
   * none of it, as nothing chosen was finished.
   */
  readonly stopped: boolean;
  /** How many files were chosen, as the notice counted them. */
  readonly total: number;
};

/**
 * Asks for files with Media's dialog and adds them (#2748), as an operation of its own (A14): once
 * they're chosen, and not before, the progress notice counts them in, and its Cancel stops the
 * rest. Anything left out is told with `notify`, as for a drop.
 */
export async function chooseAndImport(
  media: Pick<MediaApi, "choose" | "cancelChoose" | "onChooseProgress">,
  notify: (message: string) => void,
): Promise<ChosenFiles> {
  const operationId = crypto.randomUUID();
  let chosen: (progress: ImportProgress) => void = () => undefined;
  const started = new Promise<ImportProgress>((resolve) => {
    chosen = resolve;
  });
  let report: ((progress: ImportProgress) => void) | undefined;
  const stopListening = media.onChooseProgress((id, progress) => {
    if (id !== operationId) return;
    chosen(progress);
    report?.(progress);
  });
  try {
    const answer = importOutcome(() => media.choose(siteSession(), operationId), notify);
    // The dialog is open until the first count: no notice over it, and none if nothing is chosen.
    const first = await Promise.race([started, answer.then(() => undefined)]);
    if (first === undefined) {
      const { items } = await answer;
      return { items, stopped: false, total: items.length };
    }
    let stopped = false;
    const { items } = await addWithProgress({
      cancel: () => {
        stopped = true;
        return media.cancelChoose(operationId);
      },
      run: (onProgress) => {
        report = onProgress;
        onProgress(first);
        return answer;
      },
    });
    return { items, stopped, total: first.total };
  } finally {
    stopListening();
  }
}

/** The Undo notice of chosen files stopped partway, "Added 2 of 5 to Media", or none. */
export function chosenNotice(chosen: ChosenFiles): string | undefined {
  return chosen.stopped && chosen.items.length > 0
    ? t("site.media.addedSome", { done: chosen.items.length, total: chosen.total })
    : undefined;
}
