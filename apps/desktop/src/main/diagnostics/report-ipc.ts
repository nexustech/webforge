import { appChannels } from "../../shared/ipc/app.js";
import type { CallsFeature } from "../app-feature.js";
import { firstUse } from "../first-use.js";
import { registerDomainAtFirstUse } from "../ipc.js";
import type { ReportCalls } from "./report-problem.js";

/** What Report a Problem's calls work with (#2003). */
export type ReportDeps = {
  /** Loads Report a Problem's own calls: asked for once, at the first of them (#892). */
  readonly calls: () => Promise<ReportCalls>;
};

/**
 * Help › Report a Problem's calls as a feature (5.23, OL-10, #2003), registered at start-up, each
 * answered by `report-problem.ts`'s, which `calls` loads when the person first uses it (#892).
 */
export function reportFeature(deps: ReportDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      registerDomainAtFirstUse(
        ipc,
        isTrustedSender,
        {
          getReportInfo: appChannels.getReportInfo,
          openReport: appChannels.openReport,
          captureWindow: appChannels.captureWindow,
          saveWindowCapture: appChannels.saveWindowCapture,
          discardWindowCapture: appChannels.discardWindowCapture,
        },
        firstUse(deps.calls),
      );
    },
  };
}
