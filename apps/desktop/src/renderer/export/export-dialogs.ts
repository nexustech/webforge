import { emitter } from "@webforge/model/emitter";
import type { ExportChoices } from "../../shared/ipc/site.js";
import type { ReportLines } from "../editor/build-report.js";
import type { PageSizeLines } from "../site-check/index.js";

/** How the person answered "Add your site's web address?" (X3); `cancel` closes it unanswered. */
type WebAddressAnswer = "add" | "skip" | "skip-always" | "cancel";

/** What the export report shows (07), already translated where it's text. */
export type ExportReport = ReportLines & {
  readonly format: "folder" | "zip";
  /** The folder's or ZIP file's name. */
  readonly name: string;
  /** Its full path, shown so the person can find it (#1171). */
  readonly location: string;
  /** "Pages: 3 · Files: 16 · Size: 2.4 MB". */
  readonly summary: string;
  /** The site has no web address (X3: the prompt was skipped). */
  readonly noWebAddress: boolean;
  /** How many things Site Check lists to fix, as its title-bar button counts them (#1171). */
  readonly toFix: number;
  /** What a phone downloads for each page (#2286), where it could be worked out. */
  readonly pageSizes?: PageSizeLines;
};

/** The dialog the export flow has open, and how it answers. */
export type ExportDialogShown =
  | { readonly kind: "web-address"; readonly answer: (answer: WebAddressAnswer) => void }
  | {
      readonly kind: "options";
      readonly initial: ExportChoices;
      /** Advanced mode: *Include developer files* is offered (T2, X6). */
      readonly advanced: boolean;
      /** The last export's choices couldn't be read: `initial` is the usual ones, for this one only. */
      readonly unread: boolean;
      readonly answer: (choices: ExportChoices | undefined) => void;
    }
  | { readonly kind: "report"; readonly report: ExportReport };

/**
 * The export's dialogs (3.3): the web address prompt, the options and the report, one at a time.
 * The flow asks; the window draws whichever is shown (ExportDialogs.tsx).
 */
export type ExportDialogs = {
  shown(): ExportDialogShown | null;
  subscribe(listener: () => void): () => void;
  askWebAddress(): Promise<WebAddressAnswer>;
  /**
   * The person's choices for this export, starting from `initial`; `undefined` if cancelled. With
   * `unread`, the dialog says the last export's couldn't be read, so these are for this one only.
   */
  chooseOptions(
    initial: ExportChoices,
    advanced: boolean,
    unread?: boolean,
  ): Promise<ExportChoices | undefined>;
  showReport(report: ExportReport): void;
  /** Closes what's shown: a question as cancelled, or the report. */
  close(): void;
};

/** Creates the export's dialogs, none shown. */
export function createExportDialogs(): ExportDialogs {
  let shown: ExportDialogShown | null = null;
  const listeners = emitter();
  const show = (next: ExportDialogShown | null) => {
    shown = next;
    listeners.emit();
  };
  return {
    shown: () => shown,
    subscribe(listener) {
      return listeners.add(listener);
    },
    askWebAddress: () =>
      new Promise((resolve) =>
        show({
          kind: "web-address",
          answer: (answer) => {
            show(null);
            resolve(answer);
          },
        }),
      ),
    chooseOptions: (initial, advanced, unread = false) =>
      new Promise((resolve) =>
        show({
          kind: "options",
          initial,
          advanced,
          unread,
          answer: (choices) => {
            show(null);
            resolve(choices);
          },
        }),
      ),
    showReport: (report) => show({ kind: "report", report }),
    close: () => {
      if (shown?.kind === "web-address") shown.answer("cancel");
      else if (shown?.kind === "options") shown.answer(undefined);
      else show(null);
    },
  };
}
