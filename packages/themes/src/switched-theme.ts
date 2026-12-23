import {
  copyTheme,
  countOwnColorUses,
  type IsColorField,
  OWN_COLORS_MAX,
  type OwnColor,
  type SiteDoc,
  sameJson,
  type ThemeTokens,
} from "@webforge/model";
import { isTokenSetting, keepTokenValue, THEME_SETTINGS } from "./theme-settings.js";

/**
 * The theme `site` has once it takes `next`: a built-in theme or one of the person's own. The one
 * rule for taking a theme, whoever does it: the person switching, a new theme of theirs made from
 * another (#2788), or an AI (#2109). Every token becomes `next`'s, colours and fonts too, but:
 *
 * - the site's own colours stay (TC-1a, #1217): they're the business's, and its elements use them.
 *   `next` brings its own with it, first; one of the same id is `next`'s ({@link ownColoursOf});
 * - each setting that is the site's choice, not the look's (`siteWide`), stays as the site has it,
 *   set or not: taking a theme never turns Animations on or off (5.44, MO-1).
 *
 * `isColorField` says which fields hold colours, by the site's own components.
 */
export function switchedTheme(
  site: SiteDoc,
  next: ThemeTokens,
  isColorField: IsColorField,
): ThemeTokens {
  const theme = copyTheme(next);
  for (const setting of THEME_SETTINGS) {
    if (setting.siteWide && isTokenSetting(setting)) keepTokenValue(theme, site.theme, setting);
  }
  const ownColors = ownColoursOf(site, theme, isColorField);
  if (ownColors.length > 0) theme.ownColors = ownColors;
  return theme;
}

/** Whether `a` and `b` look the same on the page: the same tokens, whatever they're named (2.23). */
export function sameLook(a: ThemeTokens, b: ThemeTokens): boolean {
  // No list of the person's own colours is an empty one, as a site from before they had them has.
  const { own: _a, ownColors: aColours = [], ...aTokens } = a;
  const { own: _b, ownColors: bColours = [], ...bTokens } = b;
  return sameJson(aTokens, bTokens) && sameJson(aColours, bColours);
}

/**
 * `next`'s own colours, then those the site has that it hasn't: at most {@link OWN_COLORS_MAX}, or
 * the site wouldn't be valid. Past that, the ones to keep are, in this order, those the site's
 * elements use, those `next`'s looks use, `next`'s others and the site's others. The elements of a
 * valid site use no more than the most it may have, so none of those is ever dropped.
 */
function ownColoursOf(site: SiteDoc, next: ThemeTokens, isColorField: IsColorField): OwnColor[] {
  const brought = next.ownColors ?? [];
  const taken = new Set(brought.map(({ id }) => id));
  const kept = (copyTheme(site.theme).ownColors ?? []).filter(({ id }) => !taken.has(id));
  const all = [...brought, ...kept];
  if (all.length <= OWN_COLORS_MAX) return all;
  const { looks: _looks, ...plain } = next;
  const usedWith = (theme: ThemeTokens, id: string) =>
    countOwnColorUses({ ...site, theme }, id, isColorField) > 0;
  const rank = ({ id }: OwnColor) => {
    if (usedWith(plain, id)) return 0;
    if (usedWith(next, id)) return 1;
    return taken.has(id) ? 2 : 3;
  };
  const chosen = new Set(
    all
      .map((colour) => ({ colour, rank: rank(colour) }))
      // A stable sort: each rank keeps the order the colours are listed in.
      .sort((a, b) => a.rank - b.rank)
      .slice(0, OWN_COLORS_MAX)
      .map(({ colour }) => colour),
  );
  return all.filter((colour) => chosen.has(colour));
}
