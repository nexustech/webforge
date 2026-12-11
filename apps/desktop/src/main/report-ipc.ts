import type { IpcMain } from "electron";
import { appChannels } from "../shared/ipc/app.js";
import { registerDomain } from "./ipc.js";
import type { ReportCalls } from "./report-problem.js";

/**
 * Registers Help › Report a Problem's calls (5.23, OL-10) at start-up, each answered by
 * `report-problem.ts`'s, which `calls` loads when the person first uses it (#892).
 */
export function registerReportHandlers(
  ipc: Pick<IpcMain, "handle">,
  isTrustedSender: (senderUrl: string) => boolean,
  calls: () => Promise<ReportCalls>,
): void {
  registerDomain(
    ipc,
    isTrustedSender,
    {
      getReportInfo: appChannels.getReportInfo,
      openReport: appChannels.openReport,
      captureWindow: appChannels.captureWindow,
      saveWindowCapture: appChannels.saveWindowCapture,
      discardWindowCapture: appChannels.discardWindowCapture,
    },
    {
      getReportInfo: async () => (await calls()).getReportInfo(),
      openReport: async (route, text) => (await calls()).openReport(route, text),
      captureWindow: async () => (await calls()).captureWindow(),
      saveWindowCapture: async () => (await calls()).saveWindowCapture(),
      discardWindowCapture: async () => (await calls()).discardWindowCapture(),
    },
  );
}
