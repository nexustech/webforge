import { checkSite } from "./check.js";
import { BUILT_PAGE_RULES, type BuiltCheckInput } from "./rules/page-size.js";
import type { CheckReport } from "./types.js";

/**
 * What {@link BUILT_PAGE_RULES} find in a build of `input`'s site (#2286), with nothing ignored left
 * out. Run after a build, never as the site changes.
 */
export function checkBuiltPages({ weights, ...input }: BuiltCheckInput): CheckReport {
  return checkSite(
    input,
    "export",
    new Set(),
    // Each is given the site as it's published, as every rule is.
    BUILT_PAGE_RULES.map((rule) => ({
      ...rule,
      check: (published) => rule.check({ ...published, weights }),
    })),
  );
}
