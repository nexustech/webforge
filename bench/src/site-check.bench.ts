import { createHistoryManager } from "@webforge/history";
import { changeAnchor, publishedSite, type SiteDoc } from "@webforge/model";
import {
  checkSite,
  linksLeftBehind,
  runRule,
  SITE_CHECK_RULES,
  stillLost,
} from "@webforge/site-check";
import {
  everyRuleInput,
  withEveryRulesParts,
  withLinksOffTheWebsite,
} from "@webforge/site-check/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { beforeAll, describe, test } from "vitest";
import { measure } from "./measure.js";
import { largeSite, PAGES } from "./sites.js";

// Site Check (3.6) runs in the renderer on the open site while its panel is shown, and in main
// before each publish (ADR 0018 §4): the whole of a 20-page site of large pages. §10 sets it no
// budget; it is checked against its baseline only.

describe(`Site Check, a site of ${PAGES} large pages`, () => {
  test("every page checked for publishing", async ({ bench }) => {
    const site = largeSite();
    await measure(bench, "site-check-publish", () => {
      checkSite({ site, catalogue: CATALOGUE }, "publish");
    });
  });
});

/**
 * A fixed number of runs for each rule, as the export's benchmarks have: run for a time, the 39 of
 * them took about four minutes a run of the suite, and CI runs it four times (#2324).
 */
const RULE_RUNS = { iterations: 30, time: 0, warmupIterations: 3 };

/** The rules of links to what isn't on the website, timed on a site with some (#2791, #2872). */
const OFF_THE_WEBSITE = new Set(["leftOutLinks", "unpublishedLinks"]);

// Each rule on its own (ADR 0016, #2324): a rule runs in the renderer's idle time, one or more an
// idle period, so each is held to its own time against the base rather than only the whole check.
// The site has a post and a rule of custom CSS for each page, and the inputs that let every rule
// run (`@webforge/site-check/testing`), as the read-count test's does.
describe(`Site Check's rules, each on a site of ${PAGES} large pages`, () => {
  let input: ReturnType<typeof everyRuleInput>;
  let withLinks: ReturnType<typeof everyRuleInput>;
  // Built once the suite runs, not as it's collected.
  beforeAll(() => {
    input = everyRuleInput(withEveryRulesParts(largeSite()), CATALOGUE);
    withLinks = everyRuleInput(withLinksOffTheWebsite(withEveryRulesParts(largeSite())), CATALOGUE);
  });

  test("the published copy the rules share, made once a check", async ({ bench }) => {
    await measure(
      bench,
      "site-check-published-site",
      () => {
        publishedSite(input.site);
      },
      RULE_RUNS,
    );
  });

  for (const rule of SITE_CHECK_RULES) {
    test(rule.id, async ({ bench }) => {
      const given = OFF_THE_WEBSITE.has(rule.id) ? withLinks : input;
      // `runRule` keeps the published copy between runs, as a check of the open site does.
      await measure(
        bench,
        `site-check-rule-${rule.id}`,
        () => {
          runRule(rule, given);
        },
        RULE_RUNS,
      );
    });
  }
});

/** Pages in the site the links a step leaves behind are looked for on: as large as sites get. */
const MANY_PAGES = 100;

// What the editor asks as the person works (#2873): after each delete, which links it left behind,
// and, while its notice is open, which of those still are once typing stops.
describe(`the links a step leaves behind, on a site of ${MANY_PAGES} large pages`, () => {
  let before: SiteDoc;
  let after: SiteDoc;
  let rewritten: SiteDoc;
  const seen = (site: SiteDoc) => ({ site, catalogue: CATALOGUE });
  beforeAll(() => {
    before = largeSite(MANY_PAGES);
    const link = { kind: "page", pageId: before.homePageId, anchor: "prices" };
    for (const [id, page] of Object.entries(before.pages)) {
      page.doc.content.push({ type: "Button", props: { id: `to-${id}`, label: "Prices", link } });
    }
    const home = before.pages[before.homePageId];
    if (home === undefined) throw new Error("no home page");
    const withPrices = [
      { type: "Section", props: { id: "prices", advanced: { anchorId: "prices" }, content: [] } },
      ...home.doc.content,
    ];
    after = before;
    before = {
      ...after,
      pages: { ...after.pages, [home.id]: { ...home, doc: { ...home.doc, content: withPrices } } },
    };
    // Every page another object, as after a change to all of them.
    rewritten = structuredClone(after);
  });

  test("a delete nothing links to, as most are", async ({ bench }) => {
    await measure(bench, "lost-links-none", () => linksLeftBehind(seen(after), seen(rewritten)));
  });

  test("a delete a link on every page goes to", async ({ bench }) => {
    await measure(
      bench,
      "lost-links-every-page",
      () => linksLeftBehind(seen(before), seen(after)),
      RULE_RUNS,
    );
  });

  test("an anchor changed, a link on every page going with it", async ({ bench }) => {
    const element = { on: before.homePageId, nodeId: "prices" };
    await measure(
      bench,
      "anchor-change-every-page",
      () => {
        const history = createHistoryManager({ initial: before });
        history.run("Changed Section anchor ID", (draft) => {
          changeAnchor(draft, before, element, "our-prices");
        });
        if (history.entries().length !== 1) throw new Error("the anchor didn't change");
      },
      RULE_RUNS,
    );
  });

  test("the same links looked at again", async ({ bench }) => {
    const links = linksLeftBehind(seen(before), seen(after));
    if (links.length !== MANY_PAGES + 1) throw new Error(`${links.length} links left behind`);
    await measure(
      bench,
      "lost-links-look-again",
      () => stillLost(links, seen(rewritten)),
      RULE_RUNS,
    );
  });

  test("the same links looked for again, one of them no more where it was", async ({ bench }) => {
    const links = linksLeftBehind(seen(before), seen(after));
    const moved = structuredClone(rewritten);
    moved.pages[moved.homePageId]?.doc.content.pop();
    await measure(
      bench,
      "lost-links-look-everywhere",
      () => stillLost(links, seen(moved)),
      RULE_RUNS,
    );
  });
});
