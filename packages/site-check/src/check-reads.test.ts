import { insertPage, type PageId, publishedSite, type SiteDoc } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { largePage } from "@webforge/test-utils";
import { beforeAll, describe, expect, it } from "vitest";
import { runRule, SITE_CHECK_RULES } from "./check.js";
import { withoutLeftOut } from "./left-out.js";
import { draftLinksRule } from "./rules/content.js";
import { everyRuleInput, withEveryRulesParts, withLinksOffTheWebsite } from "./testing.js";
import type { CheckRule } from "./types.js";

// How Site Check's rules walk a site (ADR 0016, #2324): counted, not timed. Each rule runs on a
// site whose every object counts the properties read from it, so the counts are the same on every
// machine. A rule's time is held by its benchmark against the base instead
// (`bench/src/site-check.bench.ts`). The count can't see:
// - a look at the site that isn't a `get`: `in`, `Object.keys`, `for…in`, `ownKeys` (only `get` is
//   trapped);
// - work over a string's characters, as *Placeholder text*'s matching is;
// - work over what a rule builds from the site, a Map, a Set or an array: a `.includes` over a list
//   of every title, for each page, reads twice as much of a site twice the size but works four
//   times as hard;
// - the inputs that aren't the site (the catalogue, the selectors, the templates' pictures).
// Only the benchmark catches those, and only once a rule costs 0.05 ms more than its base (CI's
// floor): under that, nothing does.

/**
 * The most reads a rule may make of each node of the site (its objects and values). The most today
 * is *leftOutLinks*' 5.15 and *brokenLinks*' 5.14, then *underlinedText*'s 4.64, *unpublishedLinks*'
 * 4.14, *contrast*'s 3.97, *sampleDetails*' 3.48, *draftLinks*' 3.30 and *placeholders*' 3.16: a
 * sixth over the most. The counts don't vary, so this is room for an honest change, not for noise.
 * Any of those eight walking the site twice reads 6.3 or more, and fails; a rule under 3 walking
 * twice doesn't, and only its benchmark sees it.
 */
const READS_PER_NODE = 6;

/**
 * How much more a rule may read of a site twice the size: a rule that walks the site once reads
 * twice as much (2.00 for every rule today), and one that walks it again for each page or element
 * reads about four times as much.
 */
const GROWTH = 2.1;

/**
 * The rules that read the site's settings, not its pages or posts: the same few reads whatever its
 * size, at least one. Every other rule reads at least as many times as the site has published pages
 * and posts, so a rule whose part the fixture lacks can't pass untested.
 */
const SITE_WIDE = new Set([
  "homePage",
  "searchHidden",
  "webAddress",
  "businessDetails",
  "businessProfile",
  "searchConsole",
]);

/** A site of `pages` large pages (ADR 0007's fixture: 225 elements each), with a post for each. */
function largeSite(pages: number): SiteDoc {
  const site = testSite(largePage().content);
  for (let n = 2; n <= pages; n++) {
    const id = `page-${n}` as PageId;
    insertPage(site, id, `Page ${n}`);
    const page = site.pages[id];
    if (page !== undefined) site.pages[id] = { ...page, doc: largePage() };
  }
  return withLinksOffTheWebsite(withEveryRulesParts(site));
}

/** How many objects and values `value` holds, itself included. */
function nodes(value: unknown): number {
  if (typeof value !== "object" || value === null) return 1;
  return 1 + Object.values(value).reduce<number>((total, each) => total + nodes(each), 0);
}

/** `value`, with every object in it counting each property read from it in `count`. */
function counted<T>(value: T, count: { reads: number }, seen = new WeakMap<object, unknown>()): T {
  if (typeof value !== "object" || value === null) return value;
  const known = seen.get(value);
  if (known !== undefined) return known as T;
  const proxy = new Proxy(value, {
    get(target, key, receiver) {
      count.reads++;
      return counted(Reflect.get(target, key, receiver), count, seen);
    },
  });
  seen.set(value, proxy);
  return proxy as T;
}

/**
 * What Site Check reads of a site of `pages` pages, as `runRule` gives it to each rule: the site
 * without what a build leaves out (#2791) and the published copy of it, each made once for all the
 * rules and counted on its own, then each rule on that copy or, for a rule of drafts, on the site,
 * with what a rule of both takes out itself, as `runRule` has already, not counted again.
 * The copy itself is counted for each rule, its own pages map and page order too, which a count
 * through `runRule` would miss, as the copy is a plain object made from the site (`publishedSite`).
 * The test of *Draft links* below holds that `runRule` gives the rules of drafts the site.
 */
function readsOf(pages: number) {
  const site = largeSite(pages);
  const preparing = { reads: 0 };
  const leavingOut = { reads: 0 };
  withoutLeftOut(counted(site, leavingOut), CATALOGUE);
  const kept = withoutLeftOut(site, CATALOGUE);
  publishedSite(counted(kept, preparing));
  const rules = new Map<string, number>();
  for (const rule of SITE_CHECK_RULES) {
    const count = { reads: 0 };
    const given = rule.leftOut === true ? site : kept;
    const input = everyRuleInput(
      counted(rule.drafts === true ? given : publishedSite(given), count),
      CATALOGUE,
    );
    if (rule.leftOut === true && rule.drafts === true) {
      withoutLeftOut(input.site, CATALOGUE);
      count.reads = 0;
    }
    rule.check(input);
    rules.set(rule.id, count.reads);
  }
  // A page a rule reads at least once is a published one: the copy leaves the drafts out.
  return {
    nodes: nodes(site),
    pages: publishedSite(site).pageOrder.length,
    preparing: preparing.reads,
    leavingOut: leavingOut.reads,
    rules,
  };
}

describe("what Site Check reads of a site (ADR 0016, #2324)", () => {
  let small: ReturnType<typeof readsOf>;
  let large: ReturnType<typeof readsOf>;
  beforeAll(() => {
    small = readsOf(5);
    large = readsOf(10);
  });

  /** Holds the reads `of` makes of the two sites to a walk that grows with the site, once. */
  const expectOneWalk = (name: string, of: (reads: ReturnType<typeof readsOf>) => number) => {
    const [few, more] = [of(small), of(large)];
    expect(more, `${name} reads ${few}, then ${more} of a site twice the size`).toBeLessThanOrEqual(
      GROWTH * few,
    );
    expect(few / small.nodes, `${name}'s reads for each node`).toBeLessThanOrEqual(READS_PER_NODE);
  };

  it("prepares the published copy in one walk of the site", () => {
    expectOneWalk("publishedSite", (reads) => reads.preparing);
  });

  it("takes out what a build leaves out in one walk of the site", () => {
    expectOneWalk("withoutLeftOut", (reads) => reads.leavingOut);
  });

  it.each(SITE_CHECK_RULES.map((rule): [string, CheckRule] => [rule.id, rule]))(
    "walks the site once for %s, reading something",
    (id) => {
      const of = (reads: ReturnType<typeof readsOf>) => reads.rules.get(id) ?? 0;
      expectOneWalk(id, of);
      // Something to read: a rule whose part the fixture lacks would pass untested.
      expect(of(small), `${id} reads`).toBeGreaterThanOrEqual(SITE_WIDE.has(id) ? 1 : small.pages);
    },
  );

  it("gives a rule of drafts the site, not the copy, so it finds the link to a draft", () => {
    // The fixture's 5 pages have one draft, and a link to it: one count can't tell this apart, as
    // the rule reads the site's settings either way, but only the site has the draft to find.
    const found = runRule(draftLinksRule, everyRuleInput(largeSite(5), CATALOGUE));

    expect(found.map(({ values }) => values?.pageId)).toEqual(["page-5"]);
  });

  it("names as site-wide only the rules that read the same however large the site", () => {
    const same = SITE_CHECK_RULES.filter(
      ({ id }) => (small.rules.get(id) ?? 0) === (large.rules.get(id) ?? 0),
    ).map(({ id }) => id);

    expect(new Set(same)).toEqual(SITE_WIDE);
  });
});
