import { clearExample, findNode, type NodeDoc, type SiteDoc } from "@webforge/model";
import { teamComponent, testNode, testSite } from "@webforge/model/testing";
import { catalogueWith } from "@webforge/site-components/catalogue-data";
import { describe, expect, it } from "vitest";
import { sampleDetailsRule } from "./rules/content.js";
import { findIn } from "./test-site.test-helper.js";
import type { Finding } from "./types.js";

// What Site Check says of the texts in a list's items marked as holding an example (#2942): a row
// names all it's about, and This Is Correct clears those marks alone.

const TEAM = teamComponent();
const catalogue = catalogueWith([TEAM]);

const EMPTY = testSite();
/** One site whose page holds `node`: the same page each time, so its findings' keys compare. */
const siteOf = (node: NodeDoc): SiteDoc => {
  const home = EMPTY.pages[EMPTY.homePageId];
  if (home === undefined) throw new Error("no home page");
  const page = { ...home, doc: { ...home.doc, content: [node] } };
  return { ...EMPTY, pages: { ...EMPTY.pages, [EMPTY.homePageId]: page } };
};

const rows = (node: NodeDoc) => findIn(sampleDetailsRule, siteOf(node), { catalogue });
const named = ({ examples }: Finding) => examples?.named?.map(({ text }) => text);
const itemOf = ({ place }: Finding) => (place.kind === "element" ? place.item : undefined);

/** What This Is Correct does of `row` on `node`. */
function confirmed(node: NodeDoc, row: Finding | undefined): NodeDoc {
  const next = JSON.parse(JSON.stringify(node)) as NodeDoc;
  for (const { nodeId, marks } of row?.examples?.elements ?? []) {
    const found = findNode([next], ({ props }) => props.id === nodeId);
    if (found === undefined) throw new Error(`no element ${nodeId}`);
    for (const mark of marks) clearExample(found.props, mark);
  }
  return next;
}

/** A Team cards with `members`, each text of theirs marked, and `more` props. */
const team = (members: readonly Record<string, string>[], more: object = {}): NodeDoc =>
  testNode(TEAM.type, "team", {
    members,
    examples: Object.fromEntries(
      members.flatMap(({ id, ...texts }, index) =>
        Object.keys(texts).map((field) => [`members.${id ?? index}.${field}`, true]),
      ),
    ),
    ...more,
  });

/** A form field with a choice of each of `labels`, all marked. */
const choices = (labels: readonly string[], more: object = {}): NodeDoc =>
  testNode("FormField", "size", {
    kind: "select",
    options: labels.map((label, index) => ({ id: `c${index}`, label })),
    examples: Object.fromEntries(labels.map((_, index) => [`options.c${index}.label`, true])),
    ...more,
  });

describe("a row's names (PR 3238's review)", () => {
  it("name a price beside a text whose same number is a weight here, so none is cleared unseen", () => {
    const node = team([{ id: "dog", name: "Dogs under 30 pounds", bio: "<p>$30</p>" }]);
    const site = siteOf(node);
    site.settings = { ...site.settings, general: { ...site.settings.general, language: "en-US" } };
    const found = findIn(sampleDetailsRule, site, { catalogue });
    expect(found.map(({ examples }) => examples?.named)).toEqual([
      [{ text: "Dogs under 30 pounds", words: true }, { text: "$30" }],
    ]);
  });
});

const PRICES = Array.from({ length: 10 }, (_, index) => `£${index + 10}`);

describe("a site's own component's items", () => {
  it("have a row each that names every detail, and one is confirmed without the other", () => {
    const node = team([
      { id: "rosa.1", name: "Rosa", bio: "<p>From £45, since 9am</p>" },
      { id: "7", bio: "<p>Call by 5pm</p>" },
    ]);
    const [rosa, seven, ...others] = rows(node);
    expect(others).toEqual([]);
    expect(rosa?.examples?.named).toEqual([
      { text: "Rosa", words: true },
      { text: "£45" },
      { text: "9am" },
    ]);
    expect(itemOf(rosa as Finding)).toMatchObject({ list: "members", id: "rosa.1", index: 0 });
    expect(named(seven as Finding)).toEqual(["5pm"]);
    expect(rows(confirmed(node, rosa))).toEqual([seven]);
  });

  it("name as many as fit, and leave the rest marked for the row that follows", () => {
    const fields = Array.from({ length: 13 }, (_, index) => `text${index}`);
    const wide = teamComponent();
    const list = wide.descriptor.fields.members;
    if (list?.kind !== "list") throw new Error("no list");
    const own = {
      ...wide,
      descriptor: {
        ...wide.descriptor,
        fields: {
          members: {
            ...list,
            fields: Object.fromEntries(
              fields.map((name) => [name, { kind: "text" as const, label: name }]),
            ),
          },
        },
      },
    };
    const node = team([
      { id: "a", ...Object.fromEntries(fields.map((name, index) => [name, `£${index + 10}`])) },
    ]);
    const find = (each: NodeDoc) =>
      findIn(sampleDetailsRule, siteOf(each), { catalogue: catalogueWith([own]) });
    const [first, second, ...others] = find(node);
    expect(others).toEqual([]);
    expect(named(first as Finding)).toEqual(PRICES);
    expect(first?.examples?.more).toBeUndefined();
    expect(named(second as Finding)).toEqual(["£20", "£21", "£22"]);
    expect(find(confirmed(node, first))).toEqual([second]);
  });

  it("count what one text has too many of, as it has one mark", () => {
    const bio = `<p>${[...PRICES, "£20", "£21"].join(" or ")}</p>`;
    const [row] = rows(team([{ id: "a", name: "Rosa", bio }]));
    const [, long] = rows(team([{ id: "a", name: "Rosa", bio }]));
    expect(named(row as Finding)).toEqual(["Rosa"]);
    expect(named(long as Finding)).toEqual(PRICES);
    expect(long?.examples).toMatchObject({
      elements: [{ nodeId: "team", marks: ["members.a.bio"] }],
      more: 2,
    });
  });

  it("go by their place with no id of their own", () => {
    const node = team([{ bio: "<p>From £45</p>" }]);
    const [row] = rows(node);
    expect(row?.examples?.elements).toEqual([{ nodeId: "team", marks: ["members.0.bio"] }]);
    expect(rows(confirmed(node, row))).toEqual([]);
  });

  it("are apart from the element's own texts, whose row clears its own marks alone", () => {
    const item = { id: "a", quote: "x", bio: "<p>From £45</p>" };
    const node = testNode("Testimonial", "review", {
      quote: "Here every Saturday",
      name: "Margaret",
      members: [item],
      examples: { quote: true, name: true, "members.a.bio": true },
    });
    const [row] = rows(node);
    expect(row).toMatchObject({
      key: expect.stringMatching(/review\/quote$/),
      values: { exampleText: "Margaret", example: "Saturday" },
      examples: { elements: [{ nodeId: "review", marks: ["quote", "name"] }] },
    });
    expect(confirmed(node, row).props.examples).toEqual({ "members.a.bio": true });
  });
});

describe("a form field's choices", () => {
  it("are named five a row, and the next five are still found once those are confirmed", () => {
    const node = choices(PRICES);
    const [first, second, ...others] = rows(node);
    expect(others).toEqual([]);
    expect(named(first as Finding)).toEqual(PRICES.slice(0, 5));
    expect(named(second as Finding)).toEqual(PRICES.slice(5));
    // About five, it opens none of them; about one, that one.
    expect(itemOf(first as Finding)).toBeUndefined();
    expect(itemOf(rows(choices(["£45"]))[0] as Finding)).toMatchObject({ id: "c0" });
    expect(rows(confirmed(node, first))).toEqual([second]);
  });

  it("never join an ignored row unseen: one of its five edited, it's another row", () => {
    const node = choices(PRICES.slice(0, 6));
    const [ignored, sixth] = rows(node);
    expect(named(sixth as Finding)).toEqual(["£15"]);
    const edited = confirmed(node, {
      ...(ignored as Finding),
      examples: { elements: [{ nodeId: "size", marks: ["options.c2.label"] }] },
    });
    const after = rows(edited);
    expect(after.map(named)).toEqual([["£10", "£11", "£13", "£14", "£15"]]);
    expect(after.map(({ key }) => key)).not.toContain(ignored?.key);
  });

  it("say which form field they're in, by its label", () => {
    const known = (more: object) =>
      rows(choices(["9am", "1pm"], more)).map(({ values }) => values?.exampleText);
    expect(known({ label: "From" })).toEqual(["From"]);
    expect(known({ label: "To" })).toEqual(["To"]);
    expect(known({ label: " " })).toEqual([undefined]);
    expect(String(known({ label: "a".repeat(50) })[0])).toMatch(/^a{1,39}…$/);
  });

  it("stay ignored when they're moved about in their row", () => {
    const node = choices(["9am", "10am", "1pm"]);
    const options = node.props.options as object[];
    const moved: NodeDoc = { ...node, props: { ...node.props, options: [...options].reverse() } };
    const [before] = rows(node);
    const [after] = rows(moved);
    expect(named(after as Finding)).toEqual(["1pm", "10am", "9am"]);
    expect(after?.key).toBe(before?.key);
  });

  it("have keys short enough for a site to remember as ignored, whatever their ids", () => {
    const id = "\u{1F370}".repeat(32);
    const [row] = rows(team([{ id, name: "Rosa", bio: "<p>From £45</p>" }]));
    expect(row?.key.length).toBeLessThan(200);
  });
});

/** A plan or dish of `type` with the marked texts in `texts`. */
const priced = (type: string, id: string, texts: Readonly<Record<string, string>>): NodeDoc =>
  testNode(type, id, {
    ...texts,
    examples: Object.fromEntries(Object.keys(texts).map((field) => [field, true])),
  });

/** A Pricing section "Prices" with a plan at each of `prices`, all marked. */
const pricing = (prices: readonly string[], id = "prices"): NodeDoc =>
  testNode("Pricing", id, {
    title: "Prices",
    items: prices.map((price, index) => priced("PricingPlan", `${id}-${index}`, { price })),
  });

describe("a section's prices (#3068)", () => {
  it("are one row that names the section and each of them, whatever their currency", () => {
    const node = pricing(["£160", "from £850", "850", "40 kr"]);
    const [row, ...others] = rows(node);
    expect(others).toEqual([]);
    expect(row).toMatchObject({
      place: { kind: "element", nodeId: "prices" },
      values: { exampleText: "Prices" },
    });
    expect(row?.examples?.named).toEqual([
      { text: "£160" },
      { text: "£850" },
      { text: "850", words: true },
      { text: "40 kr" },
    ]);
    expect(rows(confirmed(node, row))).toEqual([]);
  });

  it("are named whole, in words, as a range or with their sign after (#3117, #3123)", () => {
    const node = pricing(["two hundred pounds", "£45–60", "from 850 €", "85p"]);
    expect(rows(node)[0]?.examples?.named).toEqual([
      { text: "two hundred pounds" },
      { text: "£45–60" },
      { text: "850 €" },
      { text: "85p" },
    ]);
  });

  it("name the ones left once some are edited, and nothing once all are; ignored, they come back", () => {
    const node = pricing(["£160", "£550", "£850"]);
    const [all] = rows(node);
    const one = { nodeId: "prices-0", marks: ["price"] };
    const edited = confirmed(node, { ...(all as Finding), examples: { elements: [one] } });
    const [left, ...others] = rows(edited);
    expect(others).toEqual([]);
    expect(named(left as Finding)).toEqual(["£550", "£850"]);
    expect(left?.key).not.toBe(all?.key);
    expect(rows(confirmed(edited, left))).toEqual([]);
  });

  it("are found inside a section laid out by hand, known by its first heading", () => {
    const node = testNode("Section", "shop", {
      content: [
        testNode("Heading", "title", { text: "A few favourites" }),
        testNode("Columns", "columns", {
          columns: [
            testNode("Column", "left", { content: [priced("BuyButton", "a", { price: "£24" })] }),
            testNode("Column", "right", { content: [priced("BuyButton", "b", { price: "£18" })] }),
          ],
        }),
      ],
    });
    const [row, ...others] = rows(node);
    expect(others).toEqual([]);
    expect(row).toMatchObject({
      place: { nodeId: "shop" },
      values: { exampleText: "A few favourites" },
    });
    expect(named(row as Finding)).toEqual(["£24", "£18"]);
  });

  it("leave a row of its own to a claim beside a price, which they never clear", () => {
    const claim = "Eggs from Low Farm, voted best breakfast in Kendal 2025. Add bacon for £3.";
    const roll = priced("MenuItem", "roll", { price: "£4.50", description: claim });
    const menu = testNode("Menu", "menu", {
      title: "Menu",
      items: [roll, priced("MenuItem", "tea", { price: "£2.50" })],
    });
    const found = rows(menu);
    const row = found.find((each) => named(each) !== undefined);
    const own = found.find((each) => named(each) === undefined);
    expect(found).toHaveLength(2);
    expect([...(named(row as Finding) ?? [])].sort()).toEqual(["£2.50", "£4.50"]);
    expect(own).toMatchObject({ place: { nodeId: "roll" }, values: { example: "£3" } });
    expect(own?.values?.exampleText).toMatch(/^Eggs from Low Farm, voted best/);
    // This Is Correct on either leaves the other.
    expect(rows(confirmed(menu, row))).toEqual([own]);
    expect(rows(confirmed(menu, own))).toEqual([row]);
  });

  it("name an amount once, however it's written each time", () => {
    const [row] = rows(pricing(["£4", "£4.00", "£5", "40 kr", "40 kr"]));
    expect(named(row as Finding)).toEqual(["£4", "£5", "40 kr"]);
  });

  it("leave a row of its own to what isn't a price, so nothing is confirmed unseen", () => {
    const node = testNode("Section", "about", {
      content: [
        priced("PricingPlan", "plan", { price: "£450", details: "<p>A half-day review</p>" }),
        priced("Text", "saved", { text: "<p>We've saved local families £200 a year</p>" }),
        priced("Text", "open", { text: "<p>£5 from 9am</p>" }),
        priced("PricingPlan", "other", { price: "£600" }),
      ],
    });
    const found = rows(node);
    expect(found.map(({ place }) => (place.kind === "element" ? place.nodeId : undefined))).toEqual(
      ["about", "plan", "saved", "open"],
    );
    expect(found.map(named)).toEqual([["£450", "£600"], undefined, undefined, undefined]);
    expect(found[1]?.examples?.elements).toEqual([{ nodeId: "plan", marks: ["details"] }]);
    // Two sections have a row each.
    const page = [pricing(["£1"], "one"), pricing(["£2"], "two")];
    const site = siteOf(page[0] as NodeDoc);
    site.pages[site.homePageId]?.doc.content.push(page[1] as NodeDoc);
    expect(findIn(sampleDetailsRule, site).map(named)).toEqual([["£1"], ["£2"]]);
  });

  it("are named twenty a row, and the rest are still found once those are confirmed", () => {
    const prices = Array.from({ length: 21 }, (_, index) => `£${index + 10}`);
    const node = pricing(prices);
    const [first, second, ...others] = rows(node);
    expect(others).toEqual([]);
    expect(named(first as Finding)).toEqual(prices.slice(0, 20));
    expect(named(second as Finding)).toEqual(["£30"]);
    expect(rows(confirmed(node, first))).toEqual([second]);
  });
});
