import { basename } from "node:path";
import type { SiteSnapshot } from "@webforge/model";
import type {
  ExportJob,
  ExportOutcome,
  PageSizesOutcome,
} from "../../shared/export-worker-protocol.js";
import type { ExportProgress, PageSizesResult, SiteContent } from "../../shared/ipc/site.js";
import { siteChannels } from "../../shared/ipc/site.js";
import type { ExportResult } from "../../shared/ipc-contract.js";
import type { CallsFeature } from "../app-feature.js";
import type { OwnSources } from "../component-view/site-drawings.js";
import { failedRunResult, logMissingSizes } from "../failed-run.js";
import { registerDomain } from "../ipc.js";
import { log, logFailure } from "../log.js";
import { createOperations, readMediaOrAbort } from "../operations.js";
import type { SessionSite } from "../session-site.js";
import { recordUsage } from "../usage/usage.js";

/** Native dialogs, injected so the handler can be tested without Electron. */
export type ExportDialogs = {
  /** Asks which folder to export to; `undefined` if the user cancels. */
  chooseExportFolder(): Promise<string | undefined>;
  /** Asks where to save the site's ZIP, suggesting one named after it; `undefined` if cancelled. */
  chooseExportZip(siteName: string): Promise<string | undefined>;
};

/**
 * How one export runs: where its images' and documents' bytes come from (the site it is of, #663),
 * a signal that cancels it, and what to tell of its progress (3.1).
 */
export type RunExportOptions = {
  readonly readMedia: SessionSite["readMedia"];
  readonly signal: AbortSignal;
  readonly onProgress: (progress: ExportProgress) => void;
};

/** The open site as an export of one opening of it reaches it (R6, #663). */
export type ExportSite = Pick<
  SessionSite,
  "staleReason" | "readMedia" | "exportChoices" | "setExportChoices"
>;

/** Where and how an export is written (3.3). */
export type ExportTarget = Pick<ExportJob, "destination" | "format" | "output">;

/** Builds and writes the site; in the app, in a utility process. */
export type RunExport = (
  snapshot: SiteSnapshot,
  sources: OwnSources,
  target: ExportTarget,
  options: RunExportOptions,
) => Promise<ExportOutcome>;

/** Builds the site to weigh its pages (#2286), writing nothing; in the app, in the same process. */
export type CheckPageSizes = (
  snapshot: SiteSnapshot,
  sources: OwnSources,
  options: RunExportOptions,
) => Promise<PageSizesOutcome>;

/** What the export handlers reach outside this module; injected for tests. */
export type ExportDeps = {
  readonly dialogs: ExportDialogs;
  readonly runExport: RunExport;
  readonly checkPageSizes: CheckPageSizes;
  /** Tells the window how far export `operationId` has come (3.1). */
  readonly sendProgress: (operationId: string, progress: ExportProgress) => void;
  /**
   * The open site for a call from a renderer loaded for opening `sessionId` (R6): its Media and its
   * export choices (3.3), read for the dialog and kept when an export goes ahead.
   */
  readonly site: (sessionId: string) => ExportSite;
  /**
   * Opens an export from disk: a folder's home page in the browser, a ZIP in the file manager;
   * `missing` when it isn't there any more.
   */
  readonly open: (
    target: Pick<ExportTarget, "destination" | "format">,
  ) => Promise<"opened" | "missing">;
  /**
   * Shows an export in the file manager (#1171): a folder opened, a ZIP in its folder; `missing`
   * when it isn't there any more.
   */
  readonly show: (
    target: Pick<ExportTarget, "destination" | "format">,
  ) => Promise<"opened" | "missing">;
};

/**
 * Turns the worker's outcome into what the renderer may see: counts, the warnings for the report,
 * and the folder's or file's name, never its path.
 */
export function toExportResult(
  outcome: ExportOutcome,
  target: Pick<ExportTarget, "destination" | "format">,
): ExportResult {
  // Cancelled: as when the folder dialog was, nothing changed on disk (R15).
  if (outcome.type === "cancelled") return { status: "canceled" };
  if (outcome.type === "failed") {
    // Codes only: never paths or site content (standards §4).
    log.error("Webforge could not export a site", { code: outcome.code, detail: outcome.detail });
    // The page's title goes to the renderer, which has the site anyway; never to the log.
    return failedRunResult(outcome);
  }
  logMissingSizes(outcome);
  return {
    status: "exported",
    format: target.format,
    name: basename(target.destination),
    // Shown in the report (#1171); never logged.
    location: target.destination,
    pages: outcome.pages,
    files: outcome.files,
    bytes: outcome.bytes,
    // The renderer has the site: its pages' paths and links are no news to it. Never logged.
    warnings: outcome.warnings,
    warningCount: outcome.warningCount,
    ...(outcome.sizes === undefined ? {} : { sizes: outcome.sizes }),
  };
}

/**
 * The snapshot to build: the renderer's, its images and documents named by hash. The export
 * worker asks for each one's bytes from the open site's file as it reaches it (R15), so this
 * process never holds them all; one the site no longer stores is left out, with a warning. The
 * preview builds from the same (3.2). What its own components drew is only ever main's (C5), so
 * any the renderer sent is taken out.
 */
export function snapshotOf(request: SiteContent): SiteSnapshot {
  const { drawings: _drawings, ...snapshot } = request.snapshot;
  return {
    ...snapshot,
    // Its name in Media is for the person: no build reads it.
    media: request.media.map(({ fileName: _fileName, ...image }) => image),
    documents: (request.documents ?? []).map((file) => ({ ...file })),
  };
}

/**
 * The export's calls as a calls-only feature (3.1, #2003), which `createExportFeature` registers,
 * as `siteFontsOf` registers the fonts'. The renderer sends the site snapshot and the
 * person's choices but never a path: the main process asks for the folder or ZIP file, so a
 * compromised renderer cannot write anywhere it likes, and opens only what it exported itself.
 * Image bytes come from the open site's file, as the export worker asks for them, never from the
 * renderer. Its progress goes to `sendProgress`, and the renderer can cancel it (3.1).
 *
 * Each call names the opening of the site it is for (R6, #663). An export takes that site once, as
 * it starts: one whose site was replaced by a hand-off while the dialog was open, or while it ran,
 * is cancelled and writes nothing, and never keeps its choices with the next site, nor builds with
 * its Media.
 */
export function exportFeature(deps: ExportDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      // The exports under way (or waiting for the one before), by operation: a cancel stops its
      // own.
      const operations = createOperations();
      // The last export written, and the opening of the site it was of, for Preview from disk.
      let last: { readonly target: ExportTarget; readonly sessionId: string } | undefined;
      registerDomain(
        ipc,
        isTrustedSender,
        {
          export: siteChannels.export,
          pageSizes: siteChannels.pageSizes,
          exportChoices: siteChannels.exportChoices,
          setExportChoices: siteChannels.setExportChoices,
        },
        {
          export: async (sessionId, request, operationId) => {
            // The site the export is of, taken once: it reads that site's Media only (#663). Its
            // deps hold the site, not the session, so it asks the site, here and again after the
            // dialog.
            const site = deps.site(sessionId);
            if (site.staleReason() !== undefined) return { status: "canceled" };
            // Under way from the start, the id with it: a Cancel while the dialog is open, or while
            // the choices wait at the store gate, stops it before anything is written. One name,
            // one export.
            const canceled: ExportResult = { status: "canceled" };
            return operations.run(
              operationId,
              () => canceled,
              async (signal, abort): Promise<ExportResult> => {
                const { choices } = request;
                const destination =
                  choices.format === "zip"
                    ? await deps.dialogs.chooseExportZip(request.snapshot.name)
                    : await deps.dialogs.chooseExportFolder();
                // Cancelled, or a hand-off replaced the site while the dialog was open: nothing is
                // written, and its choices aren't kept with the next site. Asked after the wait, so
                // not a check withSite can make before it (R6).
                if (
                  destination === undefined ||
                  signal.aborted ||
                  site.staleReason() !== undefined
                ) {
                  return canceled;
                }
                // Remembered once the person has gone ahead; a site that can't save them still
                // exports, and the failure is logged by its code (#990).
                if (request.forget !== true) {
                  await site
                    .setExportChoices(choices)
                    .catch((error: unknown) =>
                      logFailure("Webforge could not keep the site's export choices", error),
                    );
                }
                if (signal.aborted) return canceled;
                const target: ExportTarget = {
                  destination,
                  format: choices.format,
                  output: request.output,
                };
                const began = performance.now();
                const outcome = await deps.runExport(
                  snapshotOf(request),
                  request.sources ?? {},
                  target,
                  {
                    // A site replaced while the export runs cancels it, as Cancel would: nothing
                    // changes on disk, rather than a site written without its images.
                    readMedia: readMediaOrAbort(site, abort),
                    signal,
                    onProgress: (progress) => deps.sendProgress(operationId, progress),
                  },
                );
                if (outcome.type === "exported") last = { target, sessionId };
                const result = toExportResult(outcome, target);
                if (result.status === "exported") {
                  recordUsage({
                    kind: "exported",
                    ms: performance.now() - began,
                    pages: request.snapshot.pages.length,
                    // The images only: documents are `documents`.
                    pictures: request.media.length,
                  });
                } else if (result.status === "failed") {
                  recordUsage({ kind: "exportFailed", reason: result.reason });
                }
                return result;
              },
            );
          },
          pageSizes: async (sessionId, content, operationId) => {
            const site = deps.site(sessionId);
            const canceled: PageSizesResult = { status: "canceled" };
            if (site.staleReason() !== undefined) return canceled;
            return operations.run(
              operationId,
              () => canceled,
              async (signal, abort): Promise<PageSizesResult> => {
                const outcome = await deps.checkPageSizes(
                  snapshotOf(content),
                  content.sources ?? {},
                  {
                    // As an export's: a site replaced meanwhile cancels it (#663).
                    readMedia: readMediaOrAbort(site, abort),
                    signal,
                    onProgress: (progress) => deps.sendProgress(operationId, progress),
                  },
                );
                if (outcome.type === "measured")
                  return { status: "measured", sizes: outcome.sizes };
                if (outcome.type === "cancelled") return canceled;
                // Codes only: never paths or site content (standards §4).
                log.error("Webforge could not check the pages' sizes", {
                  code: outcome.code,
                  detail: outcome.detail,
                });
                return failedRunResult(outcome);
              },
            );
          },
          exportChoices: (sessionId) => deps.site(sessionId).exportChoices(),
          setExportChoices: async (sessionId, choices) => {
            await deps.site(sessionId).setExportChoices(choices);
          },
        },
      );
      // Only this opening's export: after File → Open of another site, it has none yet.
      const lastOf = (sessionId: string) =>
        last === undefined ||
        last.sessionId !== sessionId ||
        deps.site(sessionId).staleReason() !== undefined
          ? undefined
          : last.target;
      registerDomain(
        ipc,
        isTrustedSender,
        {
          openExport: siteChannels.openExport,
          showExport: siteChannels.showExport,
          cancelExport: siteChannels.cancelExport,
        },
        {
          openExport: async (sessionId) => {
            const target = lastOf(sessionId);
            return target === undefined ? "none" : deps.open(target);
          },
          showExport: async (sessionId) => {
            const target = lastOf(sessionId);
            return target === undefined ? "none" : deps.show(target);
          },
          cancelExport: (operationId) => {
            operations.cancel(operationId);
          },
        },
      );
    },
  };
}
