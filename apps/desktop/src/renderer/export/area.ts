import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { SiteApi } from "../../shared/ipc/site.js";
import { callMain } from "../call-main.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { whenClosed } from "../editor/first-tips.js";
import {
  OwnDrawings,
  PageSizes,
  SiteCheckToFix,
  TipPlaces,
  TrustedCode,
} from "../editor/window-services.js";
import { SITE_CHECK_PANEL_ID } from "../site-check/index.js";
import { siteSession } from "../storage/index.js";
import { exportDialogsFor } from "./ExportDialogs.js";
import { type ExportSite, registerExportCommand } from "./export-command.js";
import { createExportDialogs } from "./export-dialogs.js";

/**
 * Exports through main as operation `operationId`, telling `onProgress` each stage main reports of
 * it until it answers: another export's progress isn't this one's (A14). The export names the
 * opening of the site this page was loaded for (R6, #663): main refuses it once a hand-off has
 * replaced that site.
 */
const exportThrough =
  (site: Pick<SiteApi, "export" | "onExportProgress">): ExportSite =>
  async (request, operationId, onProgress) => {
    const stop = site.onExportProgress((of, progress) => {
      if (of === operationId) onProgress(progress);
    });
    try {
      return await site.export(siteSession(), request, operationId);
    } finally {
      stop();
    }
  };

/** Main's Preview from disk or Show the Folder, for the site open in `sessionId`. */
type OpenExported = (sessionId: string) => Promise<"opened" | "none" | "missing">;

/**
 * Preview from disk, and Show the Folder (#1171): main opens or shows what it exported itself, or
 * says it isn't there any more. A call that fails says so, and is logged (#1971).
 */
export function openExported(open: OpenExported, sessionId: string): void {
  void callMain(() => open(sessionId), {
    context: "export.open",
    failed: t("export.report.openFailed"),
  }).then((opened) => {
    // `none`: no export of the site as it's open now, which is to export it again too (#3138).
    if (opened === "missing" || opened === "none") toast.error(t("export.report.missing"));
  });
}

/**
 * File → Export Site, of the site as it is when the command runs (2.20, B1), with its dialogs
 * (3.3): the web address prompt, the options and the report, drawn in the window.
 */
export const exportCommandArea: Area<WindowContext> = {
  id: "exportCommand",
  uses: [TrustedCode, TipPlaces, SiteCheckToFix, PageSizes, OwnDrawings],
  register: (context) => {
    const { api, commands, session, settings, preferences, windowDialogs, panels, use } = context;
    const codeTrust = use(TrustedCode);
    const tips = use(TipPlaces);
    const toFix = use(SiteCheckToFix);
    const pageSizes = use(PageSizes);
    const dialogs = createExportDialogs();
    // The first export's tip (OB-4), once its report has closed.
    const stopTip = whenClosed(
      dialogs.subscribe,
      () => dialogs.shown()?.kind === "report",
      () => tips.reached("export"),
    );
    const fromDisk = (open: OpenExported) => () => openExported(open, siteSession());
    const showSiteCheck = () => panels.show(SITE_CHECK_PANEL_ID);
    const removeDialogs = windowDialogs.register({
      id: "export",
      component: exportDialogsFor(dialogs, {
        onOpen: fromDisk((sessionId) => api.site.openExport(sessionId)),
        onShowFolder: fromDisk((sessionId) => api.site.showExport(sessionId)),
        onSiteCheck: showSiteCheck,
      }),
      close: dialogs.close,
    });
    const removeCommand = registerExportCommand(commands, {
      site: () => session.history.document.getState(),
      library: () => session.library,
      catalogue: use(OwnDrawings).catalogue,
      advanced: () => preferences.getState().preferences.editorLevel === "advanced",
      exportSite: exportThrough(api.site),
      cancel: (operationId) => api.site.cancelExport(operationId),
      choices: () => api.site.exportChoices(siteSession()),
      saveChoices: (choices) => api.site.setExportChoices(siteSession(), choices),
      dialogs,
      showSettings: (part, group) => settings.show(part, group),
      showSiteCheck,
      toFix: () => toFix.getState(),
      measured: (measured) => pageSizes.setState(measured, true),
      confirmCode: (site) => codeTrust.confirm(site),
    });
    return disposers(removeDialogs, removeCommand, stopTip).dispose;
  },
};
