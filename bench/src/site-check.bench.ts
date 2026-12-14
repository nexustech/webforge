import { publishedSite } from "@webforge/model";
import { checkSite, runRule, SITE_CHECK_RULES } from "@webforge/site-check";
import { everyRuleInput, withEveryRulesParts } from "@webforge/site-check/testing";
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

// Each rule on its own (ADR 0016, #2324): a rule runs in the renderer's idle time, one or more an
// idle period, so each is held to its own time against the base rather than only the whole check.
// The site has a post and a rule of custom CSS for each page, and the inputs that let every rule
// run (`@webforge/site-check/testing`), as the read-count test's does.
describe(`Site Check's rules, each on a site of ${PAGES} large pages`, () => {
  let input: ReturnType<typeof everyRuleInput>;
  // Built once the suite runs, not as it's collected.
  beforeAll(() => {
    input = everyRuleInput(withEveryRulesParts(largeSite()), CATALOGUE);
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
      // `runRule` keeps the published copy between runs, as a check of the open site does.
      await measure(
        bench,
        `site-check-rule-${rule.id}`,
        () => {
          runRule(rule, input);
        },
        RULE_RUNS,
      );
    });
  }
});
