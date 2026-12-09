import type { SiteDoc } from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE, type Catalogue } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { collectedBy } from "./collected.js";
import { formsRule } from "./rules/forms.js";
import formsSource from "./rules/forms.ts?raw";
import { privacyPageRule, siteCollects } from "./rules/privacy.js";
import privacySource from "./rules/privacy.ts?raw";
import { findIn } from "./test-site.test-helper.js";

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

  it("names no component in the forms or privacy checks", () => {
    // The embeds the cookie policy reads are #1995's to move onto the catalogue.
    const files: Record<string, readonly [string, readonly string[]]> = {
      "forms.ts": [formsSource, []],
      "privacy.ts": [privacySource, ["Video", "Map", "EmbedVideo", "EmbedMap"]],
    };
    for (const [file, [source, allow]] of Object.entries(files)) {
      const named = Object.keys(CATALOGUE).filter(
        (type) => !allow.includes(type) && source.includes(`"${type}"`),
      );
      expect(named, file).toEqual([]);
    }
  });
});
