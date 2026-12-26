import { collectionIdSchema, type PageEntry, pageId, type SiteDoc } from "@webforge/model";
import type { CheckInput } from "./types.js";

// Site Check's fixture for what its rules cost (#2324): a site with something for every rule to
// read, for its read-count test and the benchmarks. Not part of the app.

const BLOG = collectionIdSchema.parse("blog");

/**
 * Adds to `site`, for each page it has, a Blog post and a rule of custom CSS, so the rules of posts
 * and of the site's own CSS read more as the site grows, as the pages' rules do. And it makes every
 * fifth page a draft, never the home page, with a button on the page before it linking to it: so
 * the published copy the rules share is a copy (`publishedSite` gives a site without drafts back
 * as it is), and *Draft links* walks the site (#2324). The rules of links to what isn't on the website
 * need {@link withLinksOffTheWebsite} too.
 */
export function withEveryRulesParts(site: SiteDoc): SiteDoc {
  const pages = site.pageOrder.length;
  site.pageOrder.forEach((id, position) => {
    const page = site.pages[id];
    const previous = site.pageOrder[position - 1];
    const before = previous === undefined ? undefined : site.pages[previous];
    if (
      position % 5 !== 4 ||
      id === site.homePageId ||
      page === undefined ||
      before === undefined
    ) {
      return;
    }
    site.pages[id] = { ...page, settings: { ...page.settings, draft: true } };
    before.doc.content.push({
      type: "Button",
      props: { id: `to-draft-${position}`, label: "Soon", link: { kind: "page", pageId: id } },
    });
  });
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
 * `site`, changed, with a section set to Don't publish and an item a build leaves out (#2791) on each
 * page, and a button linking to each (#2872). Apart from the parts above, as they give every rule of
 * links more to do: the benchmarks time only the two rules they are for with them, so the others
 * stay timed on the same site from one version to the next.
 */
export function withLinksOffTheWebsite(site: SiteDoc): SiteDoc {
  for (const id of site.pageOrder) {
    const targets = [
      { type: "Section", anchor: "coming-soon", hidden: true },
      { type: "NoSuchComponent", anchor: "from-later", hidden: false },
    ];
    for (const { type, anchor, hidden } of targets) {
      const link = { kind: "page", pageId: id, anchor };
      site.pages[id]?.doc.content.push(
        {
          type,
          props: { id: `${id}-${anchor}`, hidden, advanced: { anchorId: anchor }, content: [] },
        },
        { type: "Button", props: { id: `to-${id}-${anchor}`, label: "Coming soon", link } },
      );
    }
  }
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
