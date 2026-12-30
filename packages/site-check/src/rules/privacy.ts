import { eachElement, isPrivacyPage, type SiteDoc } from "@webforge/model";
import { type Catalogue, kindIn } from "@webforge/site-components/catalogue-data";
import { collectedBy } from "../collected.js";
import { exportedPlaces } from "../fields.js";
import { withoutLeftOut } from "../left-out.js";
import type { CheckRule } from "../types.js";

/** What a site collects from its visitors, for its privacy page to say (#855, PH5-1). */
export type SiteCollects = {
  /** A form a visitor writes to (a Contact form, a Form): with their name, email and phone (3.7). */
  readonly messages: boolean;
  /** A sign-up (a Newsletter's): an email address, and a name if it asks for one. */
  readonly signups: boolean;
  /** Google Analytics counts visits (B4, B7). */
  readonly visits: boolean;
};

/**
 * The kinds of section and element the export draws for `site`: not hidden, and not in a shared
 * section no page shows.
 */
function exportedTypes(site: SiteDoc): ReadonlySet<string> {
  const exported = exportedPlaces(site);
  const types = new Set<string>();
  eachElement(
    site,
    (node, on) => {
      if (exported(on)) types.add(node.type);
    },
    { skipHidden: true },
  );
  return types;
}

/**
 * What `site` collects from its visitors: the forms the export draws, by what each component
 * declares it collects in `catalogue` (#1643), and Google Analytics once it has a Measurement ID.
 * The policy pages ask it of the open site, whatever a build leaves out still in it (#2791).
 */
export const siteCollects = (site: SiteDoc, catalogue: Catalogue): SiteCollects =>
  collectedIn(withoutLeftOut(site, catalogue), catalogue);

/** {@link siteCollects}, of a site already without what a build leaves out, as a rule is given it. */
function collectedIn(site: SiteDoc, catalogue: Catalogue): SiteCollects {
  const exported = exportedPlaces(site);
  const what = new Set<string>();
  eachElement(
    site,
    (node, on) => {
      const collects = exported(on) ? collectedBy(catalogue, node) : undefined;
      if (collects !== undefined) what.add(collects.what);
    },
    { skipHidden: true },
  );
  return {
    messages: what.has("message"),
    signups: what.has("signup"),
    visits: site.settings.analytics.measurementId !== undefined,
  };
}

/**
 * Whether the export draws a video (YouTube, Vimeo) or a map for `site`, whose site may set its
 * own cookies once it loads: what its cookie policy says (#866).
 */
export function siteEmbeds(site: SiteDoc, catalogue: Catalogue): boolean {
  // Videos and maps from another site load when the visitor asks, or accepts all (B7). Found by
  // what each kind declares, never its name (#1995).
  return [...exportedTypes(withoutLeftOut(site, catalogue))].some(
    (type) => kindIn(catalogue, type)?.embedsThirdParty === true,
  );
}

/** Whether `site` has a page marked as its privacy page (Page Settings, or *Add Page › Privacy Page*). */
export function hasPrivacyPage(site: SiteDoc): boolean {
  return site.pageOrder.some((id) => {
    const page = site.pages[id];
    return page !== undefined && isPrivacyPage(page);
  });
}

/**
 * A site that collects visitors' details (a form, a Newsletter or Google Analytics) with no privacy
 * page to say what it does with them (#855, PH5-1, G20). *Should fix*: its *Fix* adds one, filled
 * in from Site Settings. One finding for the site.
 */
export const privacyPageRule: CheckRule = {
  id: "privacyPage",
  level: "should",
  check: ({ site, catalogue }) => {
    const { messages, signups, visits } = collectedIn(site, catalogue);
    if (!(messages || signups || visits) || hasPrivacyPage(site)) return [];
    return [{ key: "privacyPage", place: { kind: "pages" } }];
  },
};
