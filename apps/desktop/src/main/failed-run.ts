import type { WhatToFix } from "../shared/what-to-fix.js";

/**
 * A failed export's, publish's or saved page's outcome: the page or image to fix as its
 * worker reports it (#2685), or the item main couldn't draw (C5), its code each run's own.
 */
type FailedOutcome<Code extends string> = { readonly code: Code } & WhatToFix;

/**
 * What the renderer is told of a failed export, publish or page save (#2632, #2859): its code as the
 * reason, and the page, image or item to fix when it names one. The worker's `detail` stays in main, for the log.
 */
export function failedRunResult<Code extends string>(
  outcome: FailedOutcome<Code>,
): { readonly status: "failed"; readonly reason: Code } & Readonly<WhatToFix> {
  return {
    status: "failed",
    reason: outcome.code,
    ...(outcome.page === undefined ? {} : { page: outcome.page }),
    ...(outcome.image === undefined ? {} : { image: outcome.image }),
    ...(outcome.item === undefined ? {} : { item: outcome.item }),
    ...(outcome.place === undefined ? {} : { place: outcome.place }),
  };
}
