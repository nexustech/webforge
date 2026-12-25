import type { WhatToFix } from "../shared/what-to-fix.js";

/**
 * A failed export's, publish's or saved page's outcome, as its worker reports it: the page or image
 * to fix (#2685), its code each run's own.
 */
type FailedOutcome<Code extends string> = { readonly code: Code } & WhatToFix;

/**
 * What the renderer is told of a failed export, publish or page save (#2632, #2859): its code as the reason, and the
 * page or image to fix when the worker named one. The worker's `detail` stays in main, for the log.
 */
export function failedRunResult<Code extends string>(
  outcome: FailedOutcome<Code>,
): { readonly status: "failed"; readonly reason: Code } & Readonly<WhatToFix> {
  return {
    status: "failed",
    reason: outcome.code,
    ...(outcome.page === undefined ? {} : { page: outcome.page }),
    ...(outcome.image === undefined ? {} : { image: outcome.image }),
  };
}
