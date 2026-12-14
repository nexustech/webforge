import { collectionIdSchema, type PageEntry, pageId, type SiteDoc } from "@webforge/model";
import type { CheckInput } from "./types.js";

// Site Check's fixture for what its rules cost (#2324): a site with something for every rule to
// read, for its read-count test and the benchmarks. Not part of the app.

const BLOG = collectionIdSchema.parse("blog");

/**
 * Adds to `site`, for each page it has, a Blog post and a rule of custom CSS, so the rules of posts
 * and of the site's own CSS read more as the site grows, as the pages' rules do.
 */
export function withEveryRulesParts(site: SiteDoc): SiteDoc {
  const pages = site.pageOrder.length;
  site.collections[BLOG] = {
    id: BLOG,
    preset: "blog",
    name: "Blog",
    folder: "blog",
    fields: [
      { name: "date", label: "Date", kind: "date" },
      { name: "summary", label: "Summary", kind: "text" },
      { name: "picture", label: "Picture", kind: "image" },
    ],
    design: { before: [], after: [] },
  };
  const rules: string[] = [];
  for (let n = 1; n <= pages; n++) {
    const id = pageId(`post-${n}`);
    const post: PageEntry = {
      id,
      kind: "page",
      slug: id,
      folder: "blog",
      title: `Post ${n}`,
      collection: BLOG,
      entry: { date: "2026-01-01", ...(n % 2 === 0 ? { summary: `About post ${n}` } : {}) },
      settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
      doc: { root: { props: {} }, content: [] },
    };
    site.pages[id] = post;
    site.pageOrder.push(id);
    rules.push(`.post-${n} { color: red; }`);
  }
  site.code.css = rules.join("\n");
  return site;
}

/**
 * What every rule needs besides the site to read anything: the inputs a rule is left out of when
 * they're missing (a publish to Netlify, its last year, today, the templates' pictures and the
 * selectors the export writes).
 */
export function everyRuleInput(site: SiteDoc, catalogue: CheckInput["catalogue"]): CheckInput {
  return {
    site,
    catalogue,
    allowListConfirmed: true,
    host: "netlify",
    published: { year: 2020, thisYear: 2026 },
    today: "2026-12-14",
    templateImages: new Set(["0".repeat(64)]),
    usedSelectors: { classes: new Set(["post-1"]), ids: new Set() },
  };
}
