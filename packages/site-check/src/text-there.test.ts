import { testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { expect, it } from "vitest";
import { withDraft } from "./test-site.test-helper.js";
import { evenPlaces } from "./text-there.js";

it("counts even sections only in a theme that stripes them (#3026)", () => {
  const nodes = [testNode("Section", "one"), testNode("Section", "two")];
  const evens = (rhythm: "alternating" | "plain") => {
    const site = testSite(nodes);
    const striped = { ...site, theme: { ...site.theme, sections: { rhythm } } };
    return nodes.map(evenPlaces({ site: striped, catalogue: CATALOGUE }));
  };
  expect(evens("alternating")).toEqual([[false], [true]]);
  expect(evens("plain")).toEqual([[false], [false]]);
});

it("counts a draft page's own sections on that page, and leaves it out for one a published page has (#3026)", () => {
  const [first, shared] = [testNode("Section", "one"), testNode("Section", "shared")];
  const own = testNode("Section", "own");
  const plain = withDraft(testSite([shared]), [first, shared, testNode("Section", "two"), own]);
  const site = {
    ...plain,
    theme: { ...plain.theme, sections: { rhythm: "alternating" as const } },
  };
  const evens = evenPlaces({ site, catalogue: CATALOGUE });
  expect([first, own].map(evens)).toEqual([[false], [true]]);
  // Second there, first on Home, which is all that Site Check measures.
  expect(evens(shared)).toEqual([false]);
});
