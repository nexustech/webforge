import { type IsColorField, oneOffUsesIn } from "./own-colors.js";
import type { SiteDoc } from "./site-doc.js";

/** How many of the site's one-off colours the colour picker offers. */
const MOST = 12;

/**
 * The one-off colours (`[#rrggbb]`, ADR 0009) the site's elements already use, as `#rrggbb`, at
 * most 12 (TC-2, #1219): what the colour picker offers, so a colour used before is used again
 * without its code typed again. In Theme Studio's order ({@link oneOffUsesIn}), the most used
 * first, so Simple mode's "Other colour 2" is the same colour in both (#1738). Read from the site
 * itself: nothing is stored for it.
 */
export function oneOffColours(site: SiteDoc, isColorField: IsColorField): readonly string[] {
  return oneOffUsesIn(site, isColorField)
    .slice(0, MOST)
    .map(({ hex }) => hex);
}
