import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { SiteDoc } from "@webforge/model";
import { type ComponentLibrary, siteContentFor } from "@webforge/site-components";
import type { BuildProgress, PageSizesResult, SiteApi } from "../../shared/ipc/site.js";
import { buildProgressText, runWithProgress } from "../editor/build-flow.js";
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
  const site = flow.site();
  const operationId = crypto.randomUUID();
  const { result, progress } = await runWithProgress<BuildProgress, PageSizesResult>({
    working: t("siteCheck.pageSize.working"),
    describe: buildProgressText,
    cancelLabel: t("export.cancel"),
    cancelling: t("export.cancelling"),
    cancel: () => flow.api.cancelExport(operationId),
    run: async (onProgress) => {
      const stop = flow.api.onExportProgress((of, reached) => {
        if (of === operationId && reached.stage !== "writing") onProgress(reached);
      });
      try {
        const content = siteContentFor(site, flow.library());
        return await flow.api.pageSizes(flow.sessionId(), content, operationId);
      } finally {
        stop();
      }
    },
    failed: { status: "failed", reason: "build-failed" },
    failureKey: "siteCheck.pageSizes",
  });
  if (result.status === "failed") {
    toast.error(failure(result, site), { id: progress, description: null, action: null });
    return;
  }
  toast.dismiss(progress);
  if (result.status === "measured") flow.measured({ sizes: result.sizes, site });
}
