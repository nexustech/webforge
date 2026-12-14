import { insertPage, type PageId, publishedSite, type SiteDoc } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { largePage } from "@webforge/test-utils";
import { beforeAll, describe, expect, it } from "vitest";
import { SITE_CHECK_RULES } from "./check.js";
import { everyRuleInput, withEveryRulesParts } from "./testing.js";
import type { CheckRule } from "./types.js";

// How Site Check's rules walk a site (ADR 0016, #2324): counted, not timed. Each rule runs on a site
// whose every object counts the properties read from it, so the counts are the same on every
// machine. A rule's time is held by its benchmark against the base instead
// (`bench/src/site-check.bench.ts`), which catches what counting can't: a rule that gets slower
// per read, as *Placeholder text* would by matching more text.

/**
 * The most reads a rule may make of each node of the site (its objects and values). The most today
 * is *Underlined text*'s 5.99, then *Sample details*' 4.24 and *Placeholder text*'s 4.03 (#2324).
 * The counts don't vary, so this is room for an honest change, not for noise: a third more for the
 * costliest. The costliest walking the site twice reads about 12, and fails.
 */
const READS_PER_NODE = 8;

/**
 * How much more a rule may read of a site twice the size: a rule that walks the site once reads
 * twice as much (2.00 for every rule today), and one that walks it again for each page or element
 * reads about four times as much.
 */
const GROWTH = 2.1;

/**
 * The rules that read the site's settings, not its pages or posts: the same few reads whatever its
 * size. Every other rule reads at least once for each page, so a rule whose part the fixture lacks
 * can't pass untested.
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
  return withEveryRulesParts(site);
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
 * What Site Check reads of a site of `pages` pages: preparing its published copy once for all the
 * rules (`runRule`'s), then each rule on that copy, or on the site for a rule of drafts, as
 * `runRule` gives them.
 */
function readsOf(pages: number) {
  const site = largeSite(pages);
  const preparing = { reads: 0 };
  publishedSite(counted(site, preparing));
  const published = publishedSite(site);
  const rules = new Map<string, number>();
  for (const rule of SITE_CHECK_RULES) {
    const count = { reads: 0 };
    const read = rule.drafts === true ? site : published;
    rule.check(everyRuleInput(counted(read, count), CATALOGUE));
    rules.set(rule.id, count.reads);
  }
  return { nodes: nodes(site), preparing: preparing.reads, rules };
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

  it.each(SITE_CHECK_RULES.map((rule): [string, CheckRule] => [rule.id, rule]))(
    "walks the site once for %s, reading something",
    (id) => {
      const of = (reads: ReturnType<typeof readsOf>) => reads.rules.get(id) ?? 0;
      expectOneWalk(id, of);
      // Something to read: a rule whose part the fixture lacks would pass untested.
      expect(of(small), `${id} reads`).toBeGreaterThanOrEqual(SITE_WIDE.has(id) ? 1 : 5);
    },
  );

  it("names as site-wide only the rules that read the same however large the site", () => {
    const same = SITE_CHECK_RULES.filter(
      ({ id }) => (small.rules.get(id) ?? 0) === (large.rules.get(id) ?? 0),
    ).map(({ id }) => id);

    expect(new Set(same)).toEqual(SITE_WIDE);
  });
});
