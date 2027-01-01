import { t } from "@webforge/i18n";
import { pagePath, type SiteDoc } from "@webforge/model";
import type { ReportedWarnings } from "../../shared/ipc/site.js";

/** What the report says of each kind of warning, about its page. */
const WARNING_TEXTS = {
  "broken-link": "export.report.brokenLink",
  "missing-image": "export.report.missingImage",
  "not-minified": "export.report.notMinified",
  "missing-icon": "export.report.missingIcon",
  "missing-logo": "export.report.missingLogo",
  "missing-logo-on-dark": "export.report.missingLogoOnDark",
  "small-icon": "export.report.smallIcon",
  "form-unset": "export.report.formUnset",
  "custom-script": "export.report.customScript",
  "missing-kept-file": "export.report.missingKeptFile",
  "item-left-out": "export.report.itemLeftOut",
  "item-untrusted": "export.report.itemUntrusted",
  "item-nothing-shown": "export.report.itemNothingShown",
  "item-faulty": "export.report.itemFaulty",
  "item-loose-list-item": "export.report.itemLooseListItem",
  "item-loose-table-part": "export.report.itemLooseTablePart",
  "item-loose-in-table": "export.report.itemLooseInTable",
  "item-too-many-classes": "export.report.itemTooManyClasses",
  "item-unknown-behaviour": "export.report.itemUnknownBehaviour",
  "item-misplaced-part": "export.report.itemMisplacedPart",
  "item-newer": "export.report.itemNewer",
} as const;

/** The texts of those that can be in the Header or Footer, which pages share (#2791). */
const REGION_TEXTS = {
  "missing-image": "export.report.missingImageIn",
  "item-left-out": "export.report.itemLeftOutIn",
  "item-untrusted": "export.report.itemUntrustedIn",
  "item-nothing-shown": "export.report.itemNothingShownIn",
  "item-faulty": "export.report.itemFaultyIn",
  "item-loose-list-item": "export.report.itemLooseListItemIn",
  "item-loose-table-part": "export.report.itemLooseTablePartIn",
  "item-loose-in-table": "export.report.itemLooseInTableIn",
  "item-too-many-classes": "export.report.itemTooManyClassesIn",
  "item-unknown-behaviour": "export.report.itemUnknownBehaviourIn",
  "item-misplaced-part": "export.report.itemMisplacedPartIn",
  "item-newer": "export.report.itemNewerIn",
} as const satisfies Partial<Record<keyof typeof WARNING_TEXTS, string>>;

/** The text for `code` in the Header or Footer: its page's text where it has none of its own. */
const regionText = (code: keyof typeof WARNING_TEXTS) =>
  code in REGION_TEXTS ? REGION_TEXTS[code as keyof typeof REGION_TEXTS] : WARNING_TEXTS[code];

/** A build's report as the person reads it: a line for each warning, and how many more there were. */
export type ReportLines = {
  /** Each problem found, by its page ("On “About”, a link goes to…"). */
  readonly issues: readonly string[];
  /** How many more there were than `issues` lists. */
  readonly more: number;
};

/** The title of each of `site`'s pages, by the path a build has it at. */
export const titlesByPath = (site: SiteDoc): ReadonlyMap<string, string> =>
  new Map(Object.values(site.pages).map((page) => [pagePath(page, site.homePageId), page.title]));

/**
 * What a build of `site` warned of, as Export's report and *Your site is live* list it (#2937): each
 * warning by the title of its page, or as the Header's or Footer's.
 */
export function reportLines(
  { warnings, warningCount }: ReportedWarnings,
  site: SiteDoc,
): ReportLines {
  const titles = titlesByPath(site);
  return {
    issues: warnings.map((warning) =>
      t(warning.place === undefined ? WARNING_TEXTS[warning.code] : regionText(warning.code), {
        page: titles.get(warning.page) ?? warning.page,
        region: warning.place === undefined ? "" : t(`canvas.sharedRegion.${warning.place}`),
        // The line of custom.js's mistake, the name of a missing kept file, the name of a site's
        // own component left out; the other warnings' texts use none of them.
        line: warning.detail,
        file: warning.detail,
        name: warning.detail,
      }),
    ),
    more: Math.max(0, warningCount - warnings.length),
  };
}
