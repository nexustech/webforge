import { fileURLToPath } from "node:url";
import type { SiteDoc } from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import {
  CATALOGUE,
  type Catalogue,
  catalogueComponentSchema,
} from "@webforge/site-components/catalogue-data";
import { isTestOrStory, sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it } from "vitest";
import { collectedBy } from "./collected.js";
import { formsRule } from "./rules/forms.js";
import { privacyPageRule, siteCollects } from "./rules/privacy.js";
import { findIn } from "./test-site.test-helper.js";

/** The repository's root, which the guard below searches from. */
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

// Forms found by what a component declares it collects, never by its name (#1643): a made-up
// sign-up in the Hero, collected only with "Email sign-up", as #1637 will add, and found by both
// checks just as a Newsletter is.

const hero = CATALOGUE.Hero;
if (hero === undefined) throw new Error("no Hero in the catalogue");
/** The catalogue with a Hero that collects a sign-up while `under` is "signup", "buttons" by default. */
const catalogue: Catalogue = {
  ...CATALOGUE,
  Hero: {
    ...hero,
    defaults: { ...hero.defaults, under: "buttons" },
    collects: { what: "signup", addressField: "signupAction", when: { under: "signup" } },
  },
};

const heroWith = (props: Record<string, unknown>): SiteDoc =>
  testSite([testNode("Hero", "top", props)]);

describe("forms found by what they collect (#1643)", () => {
  it("finds a sign-up only for the value its kind declares, a field not set as its default", () => {
    const signup = heroWith({ under: "signup" });
    expect(findIn(formsRule, signup, { catalogue })).toEqual([
      {
        key: `${signup.homePageId}/top/form`,
        place: { kind: "element", on: signup.homePageId, nodeId: "top" },
        values: { reason: "noAddress", form: "newsletter" },
      },
    ]);
    expect(siteCollects(signup, catalogue)).toMatchObject({ signups: true, messages: false });
    expect(findIn(privacyPageRule, signup, { catalogue })).toHaveLength(1);

    // Buttons, chosen or by default: nothing collected, nothing to check.
    for (const site of [heroWith({ under: "buttons" }), heroWith({})]) {
      expect(findIn(formsRule, site, { catalogue })).toEqual([]);
      expect(siteCollects(site, catalogue)).toMatchObject({ signups: false });
      expect(findIn(privacyPageRule, site, { catalogue })).toEqual([]);
    }
  });

  it("reads the sign-up's address from the field its kind names", () => {
    const set = heroWith({ under: "signup", signupAction: "https://example.com/join" });
    expect(findIn(formsRule, set, { catalogue })).toEqual([]);
    const plain = heroWith({ under: "signup", signupAction: "http://example.com/join" });
    expect(findIn(formsRule, plain, { catalogue })).toMatchObject([
      { values: { reason: "insecure", form: "newsletter" } },
    ]);
  });

  it("finds nothing for a kind the catalogue doesn't have, or a name objects have", () => {
    expect(collectedBy(catalogue, testNode("Unknown", "u"))).toBeUndefined();
    expect(collectedBy(catalogue, testNode("constructor", "c"))).toBeUndefined();
  });

  it("rejects a sign-up that doesn't say where it posts", () => {
    const kind = { ...hero, collects: { what: "signup" } };
    expect(catalogueComponentSchema.safeParse(kind).success).toBe(false);
  });
});

/**
 * What Site Check's rules and the export may still name, each with why: making a node of a kind,
 * or a word that isn't a component's (#1995). Asking what a node is goes by what its kind declares.
 */
const ALLOWED: Readonly<Record<string, string>> = {
  // The blog's index page is made with a Latest posts section.
  "packages/pipeline/src/blog-pages.ts LatestPosts": "makes the node",
  // The thanks page is made of a section with a heading, a line of text and a button.
  "packages/pipeline/src/thanks-page.ts Section": "makes the node",
  "packages/pipeline/src/thanks-page.ts Heading": "makes the node",
  "packages/pipeline/src/thanks-page.ts Text": "makes the node",
  "packages/pipeline/src/thanks-page.ts Button": "makes the node",
  // The page's shared regions, named in the HTML comments around them.
  "packages/pipeline/src/html.ts Header": "a region's name",
  "packages/pipeline/src/html.ts Footer": "a region's name",
};

describe("Site Check's rules and the export", () => {
  // Where the guard looks: the rules, and the export, read the components as data (#1995). The
  // templates make sites from named components, as the export makes its pages, so they aren't here.
  const PLACES = ["packages/site-check/src/rules", "packages/pipeline/src"];
  const quoted = (type: string) => new RegExp(`["'\`]${type}["'\`]`);

  it("ask what a node is by what its kind declares, never its name (#1995)", () => {
    const types = Object.keys(CATALOGUE);
    const sources = sourcesMatching(ROOT, `["'\`](${types.join("|")})["'\`]`, PLACES).filter(
      (file) => !isTestOrStory(file.path) && !file.path.includes(".test-helper."),
    );
    const named = sources.flatMap((file) =>
      types.filter((type) => quoted(type).test(file.text)).map((type) => `${file.path} ${type}`),
    );
    // Every allowed use is still there, which shows the search reads these files: a stale entry
    // goes, and one that names nothing would hide a search that finds nothing.
    expect(named.toSorted()).toEqual(Object.keys(ALLOWED).toSorted());
  });

  it("are where the guard looks", () => {
    // The search reads the rules' and the export's own files: each place has one it must find.
    const found = sourcesMatching(ROOT, "formsRule|privacyPageRule|withThanksPage", PLACES);
    const paths = found.map((file) => file.path);
    expect(paths).toContain("packages/site-check/src/rules/forms.ts");
    expect(paths).toContain("packages/site-check/src/rules/privacy.ts");
    expect(paths).toContain("packages/pipeline/src/thanks-page.ts");
  });
});
