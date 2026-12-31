import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `app`'s calls (#3100): see `call-row.test-helper.ts`. */
export const appRows: RowsOf<typeof ipcDomains.app> = {
  getInfo: "not covered yet",
  openCrashReports: "not covered yet",
  hasCrashNotice: "not covered yet",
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
  openGuide: "not covered yet",
  listLicences: "not covered yet",
  openChromiumLicences: "not covered yet",
  recordUsage: {
    nobodyWaits: "a log",
    why: "What the editor did, counted on this computer for Diagnostics",
  },
  getDiagnostics: "not covered yet",
  saveDiagnostics: "not covered yet",
  openDiagnosticsFolder: "not covered yet",
  clearDiagnostics: "not covered yet",
  setSpellCheckLanguage: {
    nobodyWaits: "work behind the scenes",
    why: "The spelling checker follows the site's language: without it, it keeps the last one",
  },
  getReportInfo: "not covered yet",
  openReport: "not covered yet",
  captureWindow: "not covered yet",
  saveWindowCapture: "not covered yet",
  discardWindowCapture: {
    nobodyWaits: "a clean-up",
    why: "Report a Problem's screenshot, let go as it closes: main keeps one at most",
  },
};
