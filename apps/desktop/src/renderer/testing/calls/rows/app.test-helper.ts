import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import { appEntries } from "../app-entries.test-helper.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `app`'s calls (#3100): see `call-row.test-helper.ts`. */
export const appRows: RowsOf<typeof ipcDomains.app> = {
  getInfo: { covered: appEntries.getInfo },
  openCrashReports: { covered: appEntries.openCrashReports },
  hasCrashNotice: {
    nobodyWaits: "kept for next time",
    why: "Whether to show the notice after a crash: if it can't be asked, the next start asks again",
    failureHeardBy: "Nobody needs to: false says there was no crash, not that it failed",
  },
  markCrashNoticeSeen: {
    nobodyWaits: "kept for next time",
    why: "The notice has been read: if this fails, it shows once more at the next start",
  },
  reportError: {
    nobodyWaits: "a log",
    why: "An error of the editor's own, kept on this computer for a report",
  },
  logFailure: {
    nobodyWaits: "a log",
    why: "A failure's name and code, sent by whatever has already handled it",
  },
  setNativeMenus: {
    nobodyWaits: "work behind the scenes",
    why: "macOS's menus follow the editor's: the next change to a command sends them all again",
  },
  openGuide: { covered: appEntries.openGuide },
  listLicences: { covered: appEntries.listLicences },
  openChromiumLicences: { covered: appEntries.openChromiumLicences },
  recordUsage: {
    nobodyWaits: "a log",
    why: "What the editor did, counted on this computer for Diagnostics",
  },
  getDiagnostics: { covered: appEntries.getDiagnostics },
  saveDiagnostics: { covered: appEntries.saveDiagnostics },
  openDiagnosticsFolder: { covered: appEntries.openDiagnosticsFolder },
  clearDiagnostics: { covered: appEntries.clearDiagnostics },
  setSpellCheckLanguage: {
    nobodyWaits: "work behind the scenes",
    why: "The spelling checker follows the site's language: without it, it keeps the last one",
  },
  getReportInfo: { covered: appEntries.getReportInfo },
  openReport: { covered: appEntries.openReport },
  captureWindow: { covered: appEntries.captureWindow },
  saveWindowCapture: { covered: appEntries.saveWindowCapture },
  discardWindowCapture: {
    nobodyWaits: "a clean-up",
    why: "Report a Problem's screenshot, let go as it closes: main keeps one at most",
  },
};
