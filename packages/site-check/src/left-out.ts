import { type SiteDoc, siteWithout } from "@webforge/model";
import { type Catalogue, leftOutBy } from "@webforge/site-components/catalogue-data";

/**
 * Each site without what a build leaves out, by the catalogue that says what that is: a component
 * added, or one that can be drawn, changes it while the site stays the same. Kept while both are,
 * so every rule of a check gets the same.
 */
const KEPT = new WeakMap<Catalogue, WeakMap<SiteDoc, SiteDoc>>();

/**
 * `site` without the elements a build leaves out for want of a component to draw them with
 * ({@link leftOutBy}, #2791), so a check doesn't count what visitors never get. `site` itself when
 * there are none.
 */
export function withoutLeftOut(site: SiteDoc, catalogue: Catalogue): SiteDoc {
  let bySite = KEPT.get(catalogue);
  if (bySite === undefined) {
    bySite = new WeakMap();
    KEPT.set(catalogue, bySite);
  }
  let kept = bySite.get(site);
  if (kept === undefined) {
    kept = siteWithout(site, (node) => leftOutBy(catalogue, node) !== undefined);
    bySite.set(site, kept);
    // Asked again of what it gave, as a rule that reads it may, there's nothing more to take out.
    bySite.set(kept, kept);
  }
  return kept;
}
