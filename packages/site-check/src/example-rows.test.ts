import { clearExample, type NodeDoc, type SiteDoc } from "@webforge/model";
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
  const next: NodeDoc = { ...node, props: { ...node.props } };
  for (const mark of row?.examples?.marks ?? []) clearExample(next.props, mark);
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
    expect(long?.examples).toMatchObject({ marks: ["members.a.bio"], more: 2 });
  });

  it("go by their place with no id of their own", () => {
    const node = team([{ bio: "<p>From £45</p>" }]);
    const [row] = rows(node);
    expect(row?.examples?.marks).toEqual(["members.0.bio"]);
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
      examples: { marks: ["quote", "name"] },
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
      examples: { marks: ["options.c2.label"] },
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
