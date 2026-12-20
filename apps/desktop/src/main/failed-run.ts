/** A failed export's or publish's outcome, as the export worker reports it. */
type FailedOutcome<Code extends string> = {
  readonly code: Code;
  /** The title of the page to fix, for `reserved-name`. */
  readonly page?: string | undefined;
  /** The id of the Media image to replace, for `unreadable-image`. */
  readonly image?: string | undefined;
};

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
