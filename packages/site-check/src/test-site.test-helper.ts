import { type NodeDoc, type PageId, pageId, type SiteDoc, type ThemeTokens } from "@webforge/model";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { themePreset } from "@webforge/themes";
import { runRule } from "./check.js";
import type { CheckInput, CheckRule } from "./types.js";

/**
 * What `rule` finds in `site`, built from Webforge's catalogue, with `more` of its input: the site
 * as it is published unless the rule is for draft pages, as a check runs it (`runRule`). Tests
 * build `site` with @webforge/model/testing's builders (#1980).
 */
export const findIn = (rule: CheckRule, site: SiteDoc, more: Partial<CheckInput> = {}) =>
  runRule(rule, { site, catalogue: CATALOGUE, ...more });

/** The draft page that {@link withDraft} adds. */
export const DRAFT: PageId = pageId("winter");

/** `site` with a draft page ({@link DRAFT}) holding `content` (G37, #864). */
export function withDraft(site: SiteDoc, content: NodeDoc[] = []): SiteDoc {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const draft = {
    ...home,
    id: DRAFT,
    slug: "winter",
    settings: { ...home.settings, draft: true },
    doc: { root: { props: {} }, content },
  };
  return {
    ...site,
    pages: { ...site.pages, [DRAFT]: draft },
    pageOrder: [...site.pageOrder, DRAFT],
  };
}

/** The curated theme called `preset`. */
export function presetNamed(preset: string): ThemeTokens {
  const theme = themePreset(preset);
  if (theme === undefined) throw new Error(`No theme ${preset}`);
  return theme;
}
