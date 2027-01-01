import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { drawnSite, type SiteDoc } from "@webforge/model";
import { type ComponentLibrary, siteContentFor } from "@webforge/site-components";
import type { BuildProgress, PageSizesResult, SiteApi } from "../../shared/ipc/site.js";
import { buildProgressText, runWithProgress, withProgressOf } from "../editor/build-flow.js";
import { leftOutOf } from "../editor/code-left-out.js";
import type { CodeTrust } from "../editor/code-trust.js";
import { namedInFailure, namedNotDrawn } from "../editor/image-file-name.js";
import type { MeasuredSite } from "../editor/window-services.js";

/** What *Check Page Sizes* reaches. */
export type PageSizesFlow = {
  /** Ends the canvas's edit in progress, so the check has what the person sees. */
  readonly flushCanvas: () => void;
  readonly site: () => SiteDoc;
  readonly library: () => ComponentLibrary;
  readonly api: Pick<SiteApi, "pageSizes" | "cancelExport" | "onExportProgress">;
  /** The opening of the site this window was loaded for (R6). */
  readonly sessionId: () => string;
  /** What of the site's code is trusted here: main builds without the rest. */
  readonly codeTrust: Pick<CodeTrust, "writtenTrusted" | "untrustedPieces">;
  readonly measured: (measured: MeasuredSite) => void;
};

/** What to tell the person about a check of `site` that failed. */
function failure(result: Extract<PageSizesResult, { status: "failed" }>, site: SiteDoc): string {
  switch (result.reason) {
    case "build-failed":
      return t("siteCheck.pageSize.failed.build-failed");
    case "not-drawn":
      return t("siteCheck.pageSize.failed.not-drawn", namedNotDrawn(result));
    default:
      return t(`siteCheck.pageSize.failed.${result.reason}`, namedInFailure(result, site));
  }
}

/**
 * *Check Page Sizes* (#2286): has main build the site, writing nothing, its progress in a toast whose
 * Cancel stops it. Code the owner hasn't kept is left out without a question, as Site Check says
 * beside the results. Cancelled or failed, the sizes from before stay.
 */
export async function checkPageSizes(flow: PageSizesFlow): Promise<void> {
  flow.flushCanvas();
  await flow.codeTrust.writtenTrusted();
  const site = flow.site();
  // As it is for this build: code kept while it runs isn't in its sizes.
  const codeLeftOut = leftOutOf((await flow.codeTrust.untrustedPieces(drawnSite(site))) ?? []);
  const operationId = crypto.randomUUID();
  const { result, progress } = await runWithProgress<BuildProgress, PageSizesResult>({
    working: t("siteCheck.pageSize.working"),
    describe: buildProgressText,
    cancelLabel: t("export.cancel"),
    cancelling: t("export.cancelling"),
    cancel: () => flow.api.cancelExport(operationId),
    run: (onProgress) =>
      withProgressOf(
        flow.api.onExportProgress,
        operationId,
        (reached) => {
          if (reached.stage !== "writing") onProgress(reached);
        },
        async () =>
          flow.api.pageSizes(flow.sessionId(), siteContentFor(site, flow.library()), operationId),
      ),
    failed: { status: "failed", reason: "build-failed" },
    failureKey: "siteCheck.pageSizes",
  });
  toast.dismiss(progress);
  // A notice of its own, which opens in front of any that came since and stays (#2873).
  if (result.status === "failed") toast.error(failure(result, site));
  if (result.status === "measured") {
    flow.measured({ sizes: result.sizes, site, codeLeftOut, at: new Date().toISOString() });
  }
}
