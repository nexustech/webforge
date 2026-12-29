import { describe, expect, it } from "vitest";
import { testNode, testSite } from "./testing.js";
import { findUnderlinedText, hasUnderlinedNonLink, TEXT_MARK_CLASSES } from "./text-marks.js";

describe("text marks (2.25, ST-3)", () => {
  it("tells underlined text from underlined links", () => {
    expect(hasUnderlinedNonLink("<p>Plain <strong>text</strong></p>")).toBe(false);
    expect(hasUnderlinedNonLink("<p>Read <u>this</u> first</p>")).toBe(true);
    expect(hasUnderlinedNonLink('<p><a href="https://example.com"><u>A link</u></a></p>')).toBe(
      false,
    );
    expect(hasUnderlinedNonLink('<p><u><a href="https://example.com">A link</a></u></p>')).toBe(
      false,
    );
    expect(hasUnderlinedNonLink("<p><u> </u></p>")).toBe(false);
  });

  it("names a class for every highlight and every colour but Surface, each once", () => {
    // Surface text would be the page's own background: a highlight only.
    expect(TEXT_MARK_CLASSES).toHaveLength(7);
    expect(new Set(TEXT_MARK_CLASSES).size).toBe(7);
    expect(TEXT_MARK_CLASSES).not.toContain("text-base-100");
  });

  it("finds underlined text on pages, in the Header and Footer and in slots, as Site Check's tip", () => {
    const site = testSite(
      [
        testNode("Section", "section", {
          content: [testNode("Text", "text", { text: "<p><u>Fresh</u> bread</p>" })],
        }),
        testNode("Text", "linked", { text: '<p><a href="#"><u>Menu</u></a></p>' }),
      ],
      {
        layout: {
          header: [],
          footer: [testNode("Footer", "footer", { text: "<p><u>Thanks</u></p>" })],
        },
      },
    );

    expect(findUnderlinedText(site)).toEqual([
      { on: "footer", nodeId: "footer" },
      { on: site.homePageId, nodeId: "text" },
    ]);
    expect(findUnderlinedText(site, { skipHidden: true })).toHaveLength(2);
  });

  it("finds each item of a list with some, beside the element's own (#2942)", () => {
    const u = "<p><u>Fresh</u></p>";
    const site = testSite([
      testNode("custom:team", "team", {
        blurb: u,
        intro: u,
        members: [{ id: "a", bio: u, more: u }, { id: "b", bio: "<p>Baker</p>" }, { bio: u }],
      }),
    ]);
    const on = site.homePageId;
    const item = { list: "members", field: "bio" };
    expect(findUnderlinedText(site)).toEqual([
      { on, nodeId: "team" },
      { on, nodeId: "team", item: { ...item, index: 0, id: "a" } },
      { on, nodeId: "team", item: { ...item, index: 2, id: undefined } },
    ]);
    expect(
      findUnderlinedText(site, { notDrawn: (_node, _in, name) => name === "members" }),
    ).toEqual([{ on, nodeId: "team" }]);
  });
});
