import { type SiteSnapshot, type SiteWeights, siteWeightsSchema } from "@webforge/model";
import { type BuiltSite, siteWeights } from "@webforge/pipeline";

/**
 * What a phone downloads for each page of `built`, made from `site` (#2286), as an export's and a
 * publish's outcome have it: nothing when it can't be worked out, which never fails either.
 */
export function measured(
  built: BuiltSite,
  site: Pick<SiteSnapshot, "media" | "theme">,
): { readonly sizes?: SiteWeights } {
  try {
    const sizes = siteWeightsSchema.safeParse(siteWeights(built, site));
    return sizes.success ? { sizes: sizes.data } : {};
  } catch {
    return {};
  }
}
