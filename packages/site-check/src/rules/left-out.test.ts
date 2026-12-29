import {
  type NodeDoc,
  type OwnDrawing,
  type OwnDrawingProblem,
  ownDrawingKey,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { type Catalogue, catalogueWith } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { ignoreKey, leftOutCount } from "../check.js";
import { publishGate } from "../publish-gate.js";
import { findIn, withDraft } from "../test-site.test-helper.js";
import { leftOutRule } from "./left-out.js";

const card = testComponent("pricecard0000000");
const own = (id: string, props: Record<string, unknown> = {}): NodeDoc =>
  testNode(card.type, id, props);

/** The catalogue as every element of `card` drew `drawing`, or as far as is known without one. */
const drew = (drawing?: OwnDrawing): Catalogue => catalogueWith([card], () => () => drawing);
const FAULTY = drew({ problem: "code" });

/** What the rule says of `site`: where each is, and why. */
const found = (site: SiteDoc, catalogue: Catalogue) =>
  findIn(leftOutRule, site, { catalogue }).map(({ place, values }) =>
    place.kind === "element" ? [place.on, place.nodeId, values?.leftOut] : [],
  );

describe("leftOut (#2937)", () => {
  it.each<OwnDrawingProblem>([
    "values",
    "code",
    "loose-list-item",
    "loose-table-part",
    "loose-in-table",
    "too-many-classes",
    "unknown-behaviour",
    "misplaced-part",
    "newer",
  ])("lists one left out for %s", (problem) => {
    const site = testSite([own("a")]);
    expect(found(site, drew({ problem }))).toEqual([[site.homePageId, "a", problem]]);
  });

  it("lists one that draws nothing to see, and one of a newer version", () => {
    const site = testSite([own("a"), testNode("NoSuchComponent", "new")]);
    expect(found(site, drew({ html: "<p></p>" }))).toEqual([
      [site.homePageId, "a", "empty"],
      [site.homePageId, "new", "unknown"],
    ]);
  });

  it("lists one that draws more slides, or more carousels and tabs, than one can have (#2164)", () => {
    const mark = (part: string, inside: string) =>
      `<div data-wf-behaviour="${part}">${inside}</div>`;
    const slide = mark("slide", "Cakes");
    const site = testSite([own("a")]);
    for (const drawn of [
      (count: number) => mark("carousel", slide.repeat(count)),
      (count: number) => mark("carousel", slide).repeat(count),
    ]) {
      expect(found(site, drew({ html: drawn(100) }))).toEqual([]);
      expect(found(site, drew({ html: drawn(101) }))).toEqual([[site.homePageId, "a", "values"]]);
    }
  });

  it("says nothing of one that's shown, isn't drawn yet, or whose code isn't kept yet", () => {
    const site = testSite([own("a")]);
    for (const drawing of [{ html: "<p>Cakes</p>" }, undefined, { problem: "untrusted" }] as const)
      expect(found(site, drew(drawing))).toEqual([]);
  });

  it("counts each once where it's published, and none on a draft or not to be published", () => {
    const home = [own("a"), own("off", { hidden: true })];
    home.push(testNode("Section", "holder", { hidden: true, content: [own("held")] }));
    const site = withDraft(testSite(home), [own("draft")]);
    const [first, second] = site.pageOrder;
    const shared = "hours00000000000" as SharedSectionId;
    site.layout.header.push(own("head"));
    site.sharedSections[shared] = { id: shared, name: "Hours", section: own("shared") };
    for (const id of [first, second]) {
      const copy = testNode("SharedSectionCopy", `copy-${id}`, { sharedSectionId: shared });
      if (id !== undefined) site.pages[id]?.doc.content.push(copy);
    }
    expect(found(site, FAULTY)).toEqual([
      ["header", "head", "code"],
      [site.homePageId, "a", "code"],
      [shared, "shared", "code"],
    ]);
    expect(leftOutCount({ site, catalogue: FAULTY })).toBe(3);
    const ignored = new Set([ignoreKey("leftOut", `${site.homePageId}/a`)]);
    expect(leftOutCount({ site, catalogue: FAULTY }, ignored)).toBe(2);
  });

  it("never stops a publish", () => {
    const without = testSite();
    const site = { ...without, components: { [card.id]: card } };
    const withIt = testSite([own("a"), testNode("NoSuchComponent", "new")]);
    const text = testNode("Text", "text", { text: "<p>Hi</p>" });
    for (const each of [site, withIt]) each.pages[each.homePageId]?.doc.content.push(text);
    expect(publishGate(withIt, FAULTY)).toBe(publishGate(site, FAULTY));
  });

  it("goes by each one's own values", () => {
    const [good, bad] = [own("good", { text: "Cakes" }), own("bad", { text: "Buns" })];
    const drawn = { [ownDrawingKey(card, good.props)]: { html: "<p>Cakes</p>" } };
    const catalogue = catalogueWith(
      [card],
      (component) => (props) =>
        drawn[ownDrawingKey(component, props as NodeDoc["props"])] ?? { problem: "values" },
    );
    const site = testSite([good, bad]);
    expect(found(site, catalogue)).toEqual([[site.homePageId, "bad", "values"]]);
  });
});
