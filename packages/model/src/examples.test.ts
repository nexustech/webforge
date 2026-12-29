import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { nodeDocSchema } from "./documents.js";
import {
  clearEditedExamples,
  clearExample,
  exampleFields,
  isExample,
  itemExampleKey,
  itemExampleOf,
  markExamples,
} from "./examples.js";
import { siteFactKeys } from "./facts.js";
import { teamComponent, testNode, testSite } from "./testing.js";

describe("example marks (#1228, WN-3)", () => {
  it("marks fields, says which are marked, and clears one at a time", () => {
    const props: { examples?: Record<string, true> } = {};
    expect(isExample(props, "quote")).toBe(false);

    markExamples(props, ["quote", "name"]);
    expect(isExample(props, "quote")).toBe(true);
    expect(exampleFields(props)).toEqual(["quote", "name"]);

    expect(clearExample(props, "quote")).toBe(true);
    expect(props.examples).toEqual({ name: true });
    // Nothing to clear: no change.
    expect(clearExample(props, "quote")).toBe(false);
    // The last one cleared, no empty record is left behind.
    expect(clearExample(props, "name")).toBe(true);
    expect(props).toEqual({});
  });

  it("adds no record when nothing is marked", () => {
    const props: { examples?: Record<string, true> } = {};
    markExamples(props, []);
    expect(props).toEqual({});
  });

  it("is stored on a node, and nothing but a field marked true passes", () => {
    const node = (examples: unknown) => ({ type: "Text", props: { id: "t", text: "x", examples } });
    expect(nodeDocSchema.safeParse(node({ text: true })).success).toBe(true);
    expect(nodeDocSchema.safeParse(node({ "items.2.text": true })).success).toBe(true);
    expect(nodeDocSchema.safeParse(node({ text: false })).success).toBe(false);
    expect(nodeDocSchema.safeParse(node({ "": true })).success).toBe(false);
    expect(nodeDocSchema.safeParse(node(["text"])).success).toBe(false);
  });
});

describe("the marks of a list's items (#2942)", () => {
  it("reads any item's mark back as it was named", () => {
    const name = fc.stringMatching(/^[a-z][a-zA-Z0-9]{0,39}$/);
    fc.assert(
      fc.property(name, fc.string({ minLength: 1, maxLength: 64 }), name, (list, id, field) => {
        expect(itemExampleOf(itemExampleKey(list, id, field))).toEqual({ list, id, field });
      }),
    );
    expect(itemExampleOf("quote")).toBeUndefined();
  });

  it.each(["rosa.1", "7"])("keeps the mark of item %s until its own text goes", (id) => {
    const mark = itemExampleKey("members", id, "bio");
    const before = [
      { id, bio: "9am" },
      { id: "tom", bio: "Tom" },
    ];
    const marksAfter = (after: unknown) => {
      const props = { examples: { [mark]: true } as Record<string, true> };
      clearEditedExamples(props, "members", before, after);
      return exampleFields(props);
    };
    expect(marksAfter([before[0], { id: "tom", bio: "Thomas" }])).toEqual([mark]);
    expect(marksAfter([before[1], before[0]])).toEqual([mark]);
    expect(marksAfter([{ id, bio: "10am" }, before[1]])).toEqual([]);
    expect(marksAfter([before[1]])).toEqual([]);
  });

  it("gives no fact, whatever the item's id", () => {
    const facts = (examples: object) =>
      siteFactKeys(
        testSite([
          testNode(teamComponent().type, "team", {
            members: [{ id: "rosa.1", bio: "<p>From £45</p>" }],
            examples,
          }),
        ]),
        { [teamComponent().type]: teamComponent().descriptor },
      );
    const given = [...facts({})].filter((key) => key.includes("45"));
    expect(given).toEqual(["price:45.00", "amount:45.00"]);
    const marked = facts({ "members.rosa.1.bio": true });
    expect(given.filter((key) => marked.has(key))).toEqual([]);
  });
});
