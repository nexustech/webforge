import { toast } from "@webforge/editor-ui";
import { formatFileSize, pluralRefusal, reason, t } from "@webforge/i18n";
import {
  DEFAULT_EXPORT_CHOICES,
  type KeepsCode,
  type SiteDoc,
  withKeptCode,
} from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import type { ExportChoices, ExportProgress, ExportRequest } from "../../shared/ipc/site.js";
import type { ExportResult } from "../../shared/ipc-contract.js";
import { callMain } from "../call-main.js";
import { buildProgressText, gateOnSiteCheck, runWithProgress } from "../editor/build-flow.js";
import { reportLines } from "../editor/build-report.js";
import { codeLeftOut } from "../editor/code-left-out.js";
import type { CodeDecision } from "../editor/code-trust.js";
import { namedInFailure, namedNotDrawn } from "../editor/image-file-name.js";
import type { MeasuredSite } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import { pageSizeLines } from "../site-check/index.js";
import type { ExportDialogs, ExportReport } from "./export-dialogs.js";
import { exportRequestFor } from "./export-request.js";

const EXPORT_COMMAND_ID = COMMAND_IDS.exportSite;

/**
 * What to tell the person about an export of `site` that didn't happen; `null` when they
 * cancelled. An image is named as the Media panel shows it.
 */
export function exportFailure(
  result: Exclude<ExportResult, { status: "exported" }>,
  site: SiteDoc,
): string | null {
  if (result.status === "canceled") return null;
  switch (result.reason) {
    case "folder-not-empty":
      return t("export.failed.folderNotEmpty");
    case "write-failed":
      return t("export.failed.writeFailed");
    case "too-large":
      return t("export.failed.tooLarge");
    case "build-failed":
      return t("export.failed.buildFailed");
    case "not-drawn":
      return t("export.failed.not-drawn", namedNotDrawn(result));
    case "reserved-name":
    case "unreadable-image":
    case "image-too-tall":
      return t(`export.failed.${result.reason}`, namedInFailure(result, site));
  }
}

/** What an export has reached, under the toast's "Exporting…"; images and pages count from 1. */
export function progressText(progress: ExportProgress): string {
  switch (progress.stage) {
    case "writing":
      return t("export.progress.writing");
    default:
      return buildProgressText(progress);
  }
}

/** Whether `site` has its web address in Site Settings (X3). */
const hasWebAddress = (site: SiteDoc) => (site.settings.address.url ?? "") !== "";

/**
 * The report of `result`, an export of `site` (07): each warning by the title of its page, or as the
 * Header's or Footer's. `keeps` is which of the site's code it had.
 */
export function exportReport(
  result: Extract<ExportResult, { status: "exported" }>,
  site: SiteDoc,
  toFix = 0,
  keeps: KeepsCode = () => true,
): ExportReport {
  return {
    format: result.format,
    name: result.name,
    location: result.location,
    toFix,
    summary: t("export.report.summary", {
      pages: result.pages,
      files: result.files,
      size: formatFileSize(result.bytes),
    }),
    ...reportLines(result, site),
    noWebAddress: !hasWebAddress(site),
    ...(result.sizes === undefined
      ? {}
      : { pageSizes: pageSizeLines(result.sizes, codeLeftOut(site, keeps)) }),
  };
}

/** Exports a site as operation `operationId`, telling `onProgress` how far it has come (3.1). */
export type ExportSite = (
  request: ExportRequest,
  operationId: string,
  onProgress: (progress: ExportProgress) => void,
) => Promise<ExportResult>;

/** What the export command reaches: the open site, the main process's calls, the dialogs. */
export type ExportFlow = {
  /** The open site, as it is now. */
  readonly site: () => SiteDoc;
  /**
   * The site's components, as the session has them when the export starts (#2158): read once, so
   * Site Check passes the list the export is drawn with.
   */
  readonly library: () => ComponentLibrary;
  /** Those as data, with what's known to be left out (C5): what Site Check reads. */
  readonly catalogue: () => Catalogue;
  /** Advanced mode: developer files are offered (T2). */
  readonly advanced: () => boolean;
  readonly exportSite: ExportSite;
  /** Cancels export `operationId`, and no other (A14). */
  readonly cancel: (operationId: string) => Promise<null>;
  /** What the person chose for this site's last export. */
  readonly choices: () => Promise<ExportChoices>;
  /** Remembers the person's choices with the site at once. */
  readonly saveChoices: (choices: ExportChoices) => Promise<null>;
  readonly dialogs: ExportDialogs;
  /** Opens Settings on one section; `true` if the person saved (Site Settings' web address). */
  readonly showSettings: (part: string, group: string) => Promise<boolean>;
  /** Shows the Site Check panel (3.6). */
  readonly showSiteCheck: () => void;
  /** How many things Site Check lists to fix now, for the report (#1171). */
  readonly toFix: () => number;
  /** Gives Site Check what a phone downloads for each page of the site exported (#2286). */
  readonly measured: (measured: MeasuredSite) => void;
  /** Asks about the site's code its owner hasn't written here or confirmed (#649). */
  readonly confirmCode: (site: SiteDoc) => Promise<CodeDecision>;
};

/**
 * Exports `site` with `choices`, drawn with `library`'s components, showing its progress as a
 * toast whose Cancel button stops it (3.1, `runWithProgress`); the outcome comes back for the
 * report. `keep` is whether main remembers the choices for the next export.
 */
function exportWithProgress(
  flow: ExportFlow,
  site: SiteDoc,
  library: ComponentLibrary,
  choices: ExportChoices,
  keep: boolean,
): Promise<{ readonly result: ExportResult; readonly progress: string | number }> {
  // Simple mode doesn't offer developer files, so it writes none, while the site keeps Advanced
  // mode's choice (T2).
  const output = {
    minify: choices.minify,
    developerFiles: flow.advanced() && choices.developerFiles,
  };
  // This export's own name, which its progress and its Cancel button go by (A14).
  const operationId = crypto.randomUUID();
  return runWithProgress<ExportProgress, ExportResult>({
    working: t("export.working"),
    describe: progressText,
    cancelLabel: t("export.cancel"),
    cancelling: t("export.cancelling"),
    cancel: () => flow.cancel(operationId),
    run: (onProgress) =>
      flow.exportSite(
        { ...exportRequestFor(site, library, choices, output), ...(keep ? {} : { forget: true }) },
        operationId,
        onProgress,
      ),
    failed: { status: "failed", reason: "build-failed" },
    failureKey: "export",
  });
}

/**
 * Registers File → Export Site… (3.3). It first asks about code the owner hasn't written here or
 * confirmed (#649). Something Site Check lists as *Must fix* stops it at once,
 * showing Site Check (3.6, X5). While the site has no web address it first asks to add one
 * (X3), unless the person said not to for this site; *Add address* opens Site Settings there and
 * goes on once they save. Then the export dialog: a folder or a ZIP, and its options, starting from
 * the site's last choices. Main asks where to write it; the export runs in a worker, with its
 * progress in a toast, so the window stays usable. The report follows, or a toast saying what went
 * wrong. The command is disabled meanwhile.
 */
export function registerExportCommand(registry: CommandRegistry, flow: ExportFlow): () => void {
  const run = async () => {
    registry.update(EXPORT_COMMAND_ID, availability(reason("export.running")));
    try {
      await callMain(
        async () => {
          // Code from someone else's file first (#649): what the owner leaves out isn't checked, as
          // it won't be exported, and the allowed addresses count once they're confirmed.
          const code = await flow.confirmCode(flow.site());
          if (!code.go) return;
          // One list for the whole export: what Site Check passes is what the worker draws.
          const library = flow.library();
          const gate = {
            blocked: (count: number) => pluralRefusal("siteCheck.exportBlocked", count),
            showSiteCheck: flow.showSiteCheck,
            allowListConfirmed: code.allowListConfirmed,
            catalogue: flow.catalogue(),
          };
          if (!gateOnSiteCheck(withKeptCode(flow.site(), code.keeps), "export", gate)) return;
          // A site whose choices can't be read exports from the defaults, and keeps nothing of this
          // export: they'd take the place of the person's own for good (#3138).
          // said: export.choicesUnread
          const read = await callMain(() => flow.choices(), { context: "export.choices" });
          const keep = read !== undefined;
          let last = read ?? DEFAULT_EXPORT_CHOICES;
          if (last.askWebAddress && !hasWebAddress(flow.site())) {
            const answer = await flow.dialogs.askWebAddress();
            if (answer === "cancel") return;
            if (answer === "skip-always") {
              // Remembered now: it holds even if the export that follows is cancelled. Only logged if
              // it can't be: this export goes on, and it's asked again next time.
              const remembered = { ...last, askWebAddress: false };
              last = remembered;
              if (keep) {
                // silent: this export goes on, and the question is asked again next time.
                await callMain(() => flow.saveChoices(remembered), { context: "export.choices" });
              }
            }
            if (answer === "add" && !(await flow.showSettings("site", "address"))) return;
          }
          const chosen = await flow.dialogs.chooseOptions(last, flow.advanced(), !keep);
          if (chosen === undefined) return;
          // As it is now: Site Settings may have just been saved.
          const site = flow.site();
          const { result, progress } = await exportWithProgress(flow, site, library, chosen, keep);
          if (result.status === "exported") {
            toast.dismiss(progress);
            const { sizes } = result;
            if (sizes !== undefined) {
              const at = new Date().toISOString();
              flow.measured({ sizes, site, codeLeftOut: codeLeftOut(site, code.keeps), at });
            }
            flow.dialogs.showReport(exportReport(result, site, flow.toFix(), code.keeps));
            return;
          }
          const failure = exportFailure(result, site);
          // A toast updated in place keeps what it isn't given: the outcome drops the progress line
          // and the Cancel button.
          if (failure === null) toast.dismiss(progress);
          else toast.error(failure, { id: progress, description: null, action: null });
        },
        { context: "export", failed: t("export.failed.buildFailed") },
      );
    } finally {
      registry.update(EXPORT_COMMAND_ID, availability(undefined));
    }
  };
  return registry.register({
    id: EXPORT_COMMAND_ID,
    label: t("command.exportSite"),
    menu: "file",
    run,
  });
}
