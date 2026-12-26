import { eachElement, type SiteDoc } from "@webforge/model";
import { type Catalogue, kindIn, ownCodeOf } from "@webforge/site-components/catalogue-data";
import { type UsedSelectors, unusedCssRules } from "../css-rules.js";
import type { CheckRule, Finding } from "../types.js";

/**
 * `used` with every word of the site's own code (Custom Code elements, `custom.js`, the HTML of
 * every page) as a class and an id too: a script may add the class, or the HTML have the id. An
 * element's own code is found by what its kind declares in `catalogue` (#1995).
 */
export function withCodeWords(
  site: SiteDoc,
  used: UsedSelectors,
  catalogue: Catalogue,
): UsedSelectors {
  const code = [site.code.js, site.code.head, site.code.bodyEnd];
  eachElement(site, (node) => {
    const own = ownCodeOf(kindIn(catalogue, node.type), node.props);
    if (own !== undefined) code.push(own);
  });
  const words = code.join("\n").match(/[\w-]+/g) ?? [];
  return {
    classes: new Set([...used.classes, ...words]),
    ids: new Set([...used.ids, ...words]),
  };
}

/**
 * A rule in the site's own `custom.css` that nothing on the site matches (CT-8, 6.8): one of its
 * classes or ids is on no page, in the Header or Footer. Often a typing slip, or a rule left for a
 * section since deleted. A *Tip*: the CSS still works, and a script of the site's own may add the
 * class later, so a class or id its code names (Custom Code, `custom.js`) counts as used. Checked
 * only with the classes and ids the pages have (`usedSelectors`), which take rendering to know.
 * Each finding names a selector, once. Read with what the export leaves out too (`leftOut`), as the
 * Stylesheet panel reads it, so the two agree.
 */
export const unusedCssRulesRule: CheckRule = {
  id: "unusedCssRules",
  level: "tip",
  onlyWhenFound: true,
  leftOut: true,
  check: ({ site, usedSelectors, catalogue }) => {
    if (usedSelectors === undefined || site.code.css.trim() === "") return [];
    const used = withCodeWords(site, usedSelectors, catalogue);
    // One finding for each selector, however many rules repeat it (at the top level and in a
    // @media): the key names it, and Ignore covers all of them.
    const selectors = new Set(unusedCssRules(site.code.css, used).map((rule) => rule.selector));
    return [...selectors].map(
      (selector): Finding => ({
        key: `code/css/${selector}`,
        place: { kind: "code", part: "css" },
        values: { selector },
      }),
    );
  },
};
