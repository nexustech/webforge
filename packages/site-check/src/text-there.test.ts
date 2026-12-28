import { testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { expect, it } from "vitest";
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
