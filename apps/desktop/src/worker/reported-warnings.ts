import type { BuildWarning } from "@webforge/pipeline";
import { MAX_REPORTED_WARNINGS, type ReportedWarnings } from "../shared/ipc/site.js";

/** A build's `warnings` for a report, within the protocol's limits. */
export const reportedWarnings = (warnings: readonly BuildWarning[]): ReportedWarnings => ({
  warnings: warnings.slice(0, MAX_REPORTED_WARNINGS).map((warning) => ({
    code: warning.code,
    page: warning.page.slice(0, 1024),
    detail: warning.detail.slice(0, 2048),
    ...(warning.place === undefined ? {} : { place: warning.place }),
  })),
  warningCount: warnings.length,
});
