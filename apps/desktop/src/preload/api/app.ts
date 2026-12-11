import { type AppApi, appEvents } from "../../shared/ipc/app.js";
import type { Call, Listen } from "./call.js";

/** `window.webforge.app`. */
export const appApi = (call: Call, listen: Listen): AppApi => ({
  getInfo: () => call("getAppInfo"),
  openCrashReports: () => call("openCrashReports"),
  hasCrashNotice: () => call("hasCrashNotice"),
  markCrashNoticeSeen: () => call("markCrashNoticeSeen"),
  reportError: (kind, error) => call("reportError", kind, error),
  logFailure: (context, code) => call("logFailure", context, code),
  recordUsage: (usage) => call("recordUsage", usage),
  openGuide: (guide) => call("openGuide", guide),
  listLicences: () => call("listLicences"),
  openChromiumLicences: () => call("openChromiumLicences"),
  setSpellCheckLanguage: (language) => call("setSpellCheckLanguage", language),
  getDiagnostics: () => call("getDiagnostics"),
  saveDiagnostics: () => call("saveDiagnostics"),
  openDiagnosticsFolder: () => call("openDiagnosticsFolder"),
  clearDiagnostics: () => call("clearDiagnostics"),
  getReportInfo: () => call("getReportInfo"),
  openReport: (route, text) => call("openReport", route, text),
  captureWindow: () => call("captureWindow"),
  saveWindowCapture: () => call("saveWindowCapture"),
  discardWindowCapture: () => call("discardWindowCapture"),
  setNativeMenus: (menus) => call("setNativeMenus", menus),
  onRunCommand: (run) => listen(appEvents.runCommand, run),
  onCopyKept: (kept) => listen(appEvents.copyKept, kept),
  onFlushRequest: (save) =>
    listen(appEvents.flushRequest, (id) => {
      // Answer even if saving failed: the window must still be able to close.
      void save()
        .catch(() => undefined)
        .then(() => call("projectFlushed", id));
    }),
  onSitePicture: (draw, done) =>
    listen(appEvents.sitePicture, (id, step) => {
      if (step === "done") {
        done();
        return;
      }
      // Answer even if drawing failed: the main process then takes no picture.
      void draw()
        .catch(() => false)
        .then((drawn) => call("sitePictureDrawn", id, drawn));
    }),
});
