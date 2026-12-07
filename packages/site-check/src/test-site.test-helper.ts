import type { SiteDoc } from "@webforge/model";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { runRule } from "./check.js";
import type { CheckInput, CheckRule } from "./types.js";

/**
 * What `rule` finds in `site`, built from Webforge's catalogue, with `more` of its input: the site
 * as it is published unless the rule is for draft pages, as a check runs it (`runRule`). Tests
 * build `site` with @webforge/model/testing's builders (#1980).
 */
export const findIn = (rule: CheckRule, site: SiteDoc, more: Partial<CheckInput> = {}) =>
  runRule(rule, { site, catalogue: CATALOGUE, ...more });
