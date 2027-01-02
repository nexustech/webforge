import { publishedSite, type SiteDoc } from "@webforge/model";
import { withoutLeftOut } from "./left-out.js";
import { blogFeedRule, postPictureRule, postSummaryRule } from "./rules/blog.js";
import { buyButtonHttpsRule, buyButtonLinksRule } from "./rules/commerce.js";
import {
  altTextRule,
  brokenLinksRule,
  buttonLinksRule,
  draftLinksRule,
  leftOutLinksRule,
  missingImagesRule,
  outdatedYearRule,
  pastAnnouncementRule,
  placeholdersRule,
  sampleDetailsRule,
  unpublishedLinksRule,
} from "./rules/content.js";
import { unusedCssRulesRule } from "./rules/css.js";
import { externalResourcesRule } from "./rules/external.js";
import { formsRule } from "./rules/forms.js";
import {
  businessDetailsRule,
  businessProfileRule,
  mainHeadingRule,
  pageDescriptionsRule,
  sameDescriptionsRule,
  sameTitlesRule,
  searchConsoleRule,
  searchHiddenRule,
} from "./rules/found.js";
import { leftOutRule } from "./rules/left-out.js";
import { contrastRule, underlinedTextRule } from "./rules/look.js";
import { largeFilesRule, largeImagesRule, templateImagesRule } from "./rules/media.js";
import { notesRule } from "./rules/notes.js";
import {
  deviceNamesRule,
  emptyPagesRule,
  homePageRule,
  pageTitlesRule,
  webAddressRule,
} from "./rules/pages.js";
import { privacyPageRule } from "./rules/privacy.js";
import { unpublishedRule } from "./rules/unpublished.js";
import type {
  CheckInput,
  CheckLevel,
  CheckMode,
  CheckReport,
  CheckRule,
  Finding,
  RuleResult,
} from "./types.js";

/**
 * Site Check's rules (F-CHK-1, X5), in the panel's order within each level, then *Being found*'s
 * (3.17) in the order of that group.
 */
export const SITE_CHECK_RULES: readonly CheckRule[] = [
  deviceNamesRule,
  homePageRule,
  brokenLinksRule,
  draftLinksRule,
  leftOutLinksRule,
  unpublishedLinksRule,
  buttonLinksRule,
  placeholdersRule,
  sampleDetailsRule,
  pageTitlesRule,
  emptyPagesRule,
  externalResourcesRule,
  unusedCssRulesRule,
  formsRule,
  privacyPageRule,
  buyButtonLinksRule,
  buyButtonHttpsRule,
  missingImagesRule,
  leftOutRule,
  altTextRule,
  contrastRule,
  largeImagesRule,
  largeFilesRule,
  templateImagesRule,
  underlinedTextRule,
  outdatedYearRule,
  notesRule,
  unpublishedRule,
  pastAnnouncementRule,
  postSummaryRule,
  postPictureRule,
  blogFeedRule,
  searchHiddenRule,
  webAddressRule,
  pageDescriptionsRule,
  sameTitlesRule,
  sameDescriptionsRule,
  mainHeadingRule,
  businessDetailsRule,
  businessProfileRule,
  searchConsoleRule,
];

/** A rule's level in `mode`: publishing turns the publish-strict rules into *Must fix* (X5). */
export function levelIn(rule: CheckRule, mode: CheckMode): CheckLevel {
  return mode === "publish" && rule.strictOnPublish === true ? "must" : rule.level;
}

/**
 * The finding's key *Ignore* remembers: the rule's id and the finding's own key, so two rules'
 * findings at one place stay apart.
 */
export const ignoreKey = (rule: string, key: string): string => `${rule}:${key}`;

/** Each site as it is published, kept while the site is, so every rule of a check gets the same. */
const PUBLISHED = new WeakMap<SiteDoc, SiteDoc>();

/**
 * What `rule` finds in `input`'s site: the site as it is published, without its draft pages (G37,
 * #864), unless the rule is for links to them ({@link CheckRule.drafts}), and without what a build
 * leaves out (#2791), unless it's for that too ({@link CheckRule.leftOut}). Every check runs its
 * rules through this.
 */
export function runRule(rule: CheckRule, input: CheckInput): readonly Finding[] {
  return rule.check(givenTo(rule, input));
}

/**
 * {@link runRule} a little at a time, for a window that has other things to do (#3072): it gives way
 * after each piece of a rule that has `steps`, and runs any other in one.
 */
export function* ruleSteps(
  rule: CheckRule,
  input: CheckInput,
): Generator<void, readonly Finding[]> {
  const given = givenTo(rule, input);
  return rule.steps === undefined ? rule.check(given) : yield* rule.steps(given);
}

/** `input` with the site as `rule` is given it. */
function givenTo(rule: CheckRule, input: CheckInput): CheckInput {
  // What's left out goes first, drafts or not: a walk of every element, made once for all rules.
  let site = rule.leftOut === true ? input.site : withoutLeftOut(input.site, input.catalogue);
  if (rule.drafts !== true) {
    const published = PUBLISHED.get(site) ?? publishedSite(site);
    PUBLISHED.set(site, published);
    site = published;
  }
  return site === input.site ? input : { ...input, site };
}

/**
 * Checks `input`'s site for `mode` with `rules` (F-CHK-1), leaving out what the person ignored
 * (`ignored`, {@link ignoreKey}s). Ignoring works for *Should fix* and *Tips* only: what is
 * *Must fix* in this mode is always listed, as it stops the export (X5).
 */
export function checkSite(
  input: CheckInput,
  mode: CheckMode,
  ignored: ReadonlySet<string> = new Set(),
  rules: readonly CheckRule[] = SITE_CHECK_RULES,
): CheckReport {
  return reportOf((rule) => runRule(rule, input), mode, ignored, rules);
}

/**
 * `result`, with all its rule found in it, less what of that the person ignored, and less what waits for
 * another that's still listed ({@link Finding.waitsFor}), which isn't counted as ignored.
 */
export function withoutIgnored(result: RuleResult, ignored: ReadonlySet<string>): RuleResult {
  const kept =
    result.level === "must"
      ? result.findings
      : result.findings.filter(({ key }) => !ignored.has(ignoreKey(result.rule, key)));
  const listed = new Set(kept.map(({ key }) => key));
  const findings = kept.filter(({ waitsFor }) => waitsFor === undefined || !listed.has(waitsFor));
  return { ...result, findings, ignored: result.findings.length - kept.length };
}

/**
 * The report for `mode` of what each of `rules` found (`found`), leaving out what the person
 * ignored, as {@link checkSite} does. For a caller that runs the rules one by one (the panel, in
 * idle time) or filters again after an *Ignore* without running them.
 */
export function reportOf(
  found: (rule: CheckRule) => readonly Finding[],
  mode: CheckMode,
  ignored: ReadonlySet<string> = new Set(),
  rules: readonly CheckRule[] = SITE_CHECK_RULES,
): CheckReport {
  const results = rules.map((rule): RuleResult => {
    const level = levelIn(rule, mode);
    return withoutIgnored(
      {
        rule: rule.id,
        level,
        ...(rule.group === undefined ? {} : { group: rule.group }),
        ...(rule.oneTime === undefined ? {} : { oneTime: rule.oneTime }),
        ...(rule.onlyWhenFound === undefined ? {} : { onlyWhenFound: rule.onlyWhenFound }),
        findings: found(rule),
        ignored: 0,
      },
      ignored,
    );
  });
  return { mode, results };
}

/**
 * How many items of `input`'s site are known to be left out of its website, less those `ignored`
 * (#2937): what Publish says before it starts, by the rule Site Check lists them with.
 */
export function leftOutCount(input: CheckInput, ignored: ReadonlySet<string> = new Set()): number {
  const [result] = checkSite(input, "publish", ignored, [leftOutRule]).results;
  return result?.findings.length ?? 0;
}

/** How many findings in `report` are *Must fix*: what stops an export or publish (X5). */
export function blockingCount(report: CheckReport): number {
  return report.results
    .filter((result) => result.level === "must")
    .reduce((count, result) => count + result.findings.length, 0);
}
