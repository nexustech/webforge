import type { SiteDoc } from "@webforge/model";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import { blockingCount, checkSite } from "./check.js";

/**
 * How many *Must fix* findings stop `site` from being published (ADR 0018 §4, A6): Site Check in
 * publish mode, where broken links, placeholders, forms, page titles and the web address must be
 * fixed too. The main process runs it on the site it is about to build, before saving anything or
 * starting the build, so neither a renderer that skipped its own check nor a stored version that
 * never passed one can be published (X5). `catalogue`: the site's components as data, its own
 * included (#2158), as the site's file holds them. `allowListConfirmed` as for {@link checkSite}: whether
 * the site's owner confirmed its allowed external addresses on this computer (#649). `host`: the
 * destination's, for a publish to Netlify, whose forms send only there (4.2).
 */
export function publishGate(
  site: SiteDoc,
  catalogue: Catalogue,
  options: { readonly allowListConfirmed?: boolean; readonly host?: "netlify" | undefined } = {},
): number {
  const input = {
    site,
    catalogue,
    ...(options.allowListConfirmed === true ? { allowListConfirmed: true } : {}),
    ...(options.host === undefined ? {} : { host: options.host }),
  };
  return blockingCount(checkSite(input, "publish"));
}
