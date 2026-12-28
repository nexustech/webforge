import type { StoredComponent } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { drawnValues, placedValue } from "./drawn-values.js";
import { MAX_TEXT_LENGTH } from "./field-values.js";

const descriptor: Pick<StoredComponent["descriptor"], "fields" | "defaults"> = {
  fields: {
    title: { kind: "text", label: "Title" },
    tone: { kind: "select", label: "Tone", options: [{ label: "Plain", value: "plain" }] },
    shown: { kind: "toggle", label: "Shown" },
    blurb: { kind: "richtext", label: "Blurb" },
    prices: {
      kind: "list",
      label: "Prices",
      itemLabel: "Price",
      fields: { name: { kind: "text", label: "Name" }, hot: { kind: "toggle", label: "Hot" } },
      defaults: { name: "New", hot: false },
    },
  },
  defaults: {
    title: "Our prices",
    tone: "plain",
    shown: true,
    blurb: "<p>Baked here</p>",
    prices: [{ id: "1", name: "Rye", hot: true }],
  },
};

/** What it's drawn with as a new one: of its rich text, only that there is some (#2163). */
const DRAWN = { ...descriptor.defaults, blurb: true };

const prices = (items: unknown) => drawnValues(descriptor, { prices: items }).prices;

describe("drawnValues (6.23)", () => {
  it("gives each field's default where there's no value", () => {
    expect(drawnValues(descriptor, {})).toEqual(DRAWN);
  });

  it("gives the element's own values, and nothing that isn't a field", () => {
    const props = { title: "", shown: false, id: "e1", lookColor: "red", constructor: "x" };
    expect(drawnValues(descriptor, props)).toEqual({
      ...DRAWN,
      title: "",
      shown: false,
    });
  });

  it("gives the default for a value its field can't hold", () => {
    const props = { title: 3, tone: "loud", shown: "yes", blurb: null, prices: "none" };
    expect(drawnValues(descriptor, props)).toEqual(DRAWN);
  });

  it("gives one value where an older Webforge kept one for each device", () => {
    const props = { tone: { $responsive: { desktop: "plain" } } };
    expect(drawnValues(descriptor, props).tone).toBe("plain");
  });

  it("says of rich text, a picture and a link only whether there is one (#2163)", () => {
    const placed = {
      fields: {
        blurb: { kind: "richtext", label: "Blurb" },
        photo: { kind: "media", label: "Photo" },
        more: { kind: "link", label: "More" },
      },
      defaults: { blurb: "<p>Baked here</p>" },
    } as const;
    const none = { blurb: false, photo: false, more: false };

    expect(drawnValues(placed, {})).toEqual({ ...none, blurb: true });
    for (const blurb of ["", "<p></p>", "<p>&nbsp;</p>", "<script>x()</script>"]) {
      expect(drawnValues(placed, { blurb, photo: "cake", more: "" }), blurb).toEqual(none);
    }
    const more = { kind: "url", href: "https://example.com" };
    expect(drawnValues(placed, { photo: { mediaId: "cake" }, more })).toEqual({
      blurb: true,
      photo: true,
      more: true,
    });
  });

  it("puts in what it says there is, rich text cleaned, the default's too (#2163)", () => {
    const blurb = { kind: "richtext", label: "Blurb" } as const;
    const unsafe = '<p onclick="x()">Hi<script>x()</script></p>';
    expect(placedValue(blurb, unsafe, "")).toBe("<p>Hi</p>");
    expect(placedValue(blurb, undefined, unsafe)).toBe("<p>Hi</p>");
    expect(placedValue({ kind: "text", label: "Title" }, "Hi", "")).toBeUndefined();
  });

  it("puts the default in place of rich text over the limit, so none may grow past it (#2853)", () => {
    const blurb = { kind: "richtext", label: "Blurb" } as const;
    const long = (length: number) => `<p>${"a".repeat(length - "<p></p>".length)}</p>`;
    const most = long(MAX_TEXT_LENGTH);
    expect(placedValue(blurb, most, "<p>Hi</p>")).toBe(most);
    expect(placedValue(blurb, long(MAX_TEXT_LENGTH + 1), "<p>Hi</p>")).toBe("<p>Hi</p>");
  });

  it("takes a list item by item: a bad value, or something that's no item, loses no other", () => {
    expect(
      prices([{ id: "a", name: "Rye", hot: "very", note: "x" }, null, "x", [], { id: "b" }]),
    ).toEqual([
      { id: "a", name: "Rye", hot: false },
      { id: "b", name: "New", hot: false },
    ]);
    expect(prices([])).toEqual([]);
  });

  it("gives an item without an id one of its own, the same each time", () => {
    const items = [{ name: "a" }, { id: "", name: "b" }, { id: 3, name: "c" }];
    expect(prices(items)).toMatchObject([{ id: "item-1" }, { id: "item-2" }, { id: "item-3" }]);
    expect(prices(items)).toEqual(prices(items));
  });

  it("gives an item a new id when one before it has the same, never one a later item has (#2803)", () => {
    const items = [{ id: "a" }, { id: "a" }, { id: "item-1" }, { id: "x".repeat(65) }, { id: "a" }];
    expect(prices(items)).toMatchObject([
      { id: "a" },
      { id: "item-2" },
      { id: "item-1" },
      { id: "item-3" },
      { id: "item-4" },
    ]);
  });

  it("draws a list with the 100 items its field may hold, and no more", () => {
    expect(prices(Array.from({ length: 150 }, (_, id) => ({ id: String(id) })))).toHaveLength(100);
  });

  it("gives an item whose id no place can be named by one of its own (#2942)", () => {
    // Half of an emoji, as a file cut in the middle of one can have: no address can hold it.
    expect(prices([{ id: "a\uD83C" }, { id: "\u{1F370}" }])).toMatchObject([
      { id: "item-1" },
      { id: "\u{1F370}" },
    ]);
  });

  it("says of an item's picture, link and rich text only whether there is one (#2942)", () => {
    const team = {
      fields: {
        members: {
          kind: "list",
          label: "Members",
          itemLabel: "Member",
          fields: {
            name: { kind: "text", label: "Name" },
            photo: { kind: "media", label: "Photo" },
            more: { kind: "link", label: "More" },
            bio: { kind: "richtext", label: "Bio" },
          },
          defaults: { name: "Name", bio: "<p>Baker</p>" },
        },
      },
      defaults: {},
    } as const;
    const more = { kind: "url", href: "https://rosa.example" };
    const members = [
      { id: "a", name: "Rosa", photo: { mediaId: "rosa" }, more, bio: "<p></p>" },
      { id: "b", photo: "rosa", more: { kind: "url", href: "" } },
    ];
    expect(drawnValues(team, { members })).toEqual({
      members: [
        { id: "a", name: "Rosa", photo: true, more: true, bio: false },
        { id: "b", name: "Name", photo: false, more: false, bio: true },
      ],
    });
  });
});
