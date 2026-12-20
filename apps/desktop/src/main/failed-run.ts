import type { ExportOutcome, PublishOutcome } from "../shared/export-worker-protocol.js";

/**
 * A failed export's or publish's outcome, as the export worker reports it: its page and image as
 * the protocol has them, its code each run's own.
 */
type FailedOutcome<Code extends string> = { readonly code: Code } & Pick<
  Extract<ExportOutcome | PublishOutcome, { type: "failed" }>,
  "page" | "image"
>;

/**
 * What the renderer is told of a failed export or publish (#2632): its code as the reason, and the
 * page or image to fix when the worker named one. The worker's `detail` stays in main, for the log.
 */
export function failedRunResult<Code extends string>(
  outcome: FailedOutcome<Code>,
): {
  readonly status: "failed";
  readonly reason: Code;
  readonly page?: string;
  readonly image?: string;
} {
  return {
    status: "failed",
    reason: outcome.code,
    ...(outcome.page === undefined ? {} : { page: outcome.page }),
    ...(outcome.image === undefined ? {} : { image: outcome.image }),
  };
}
