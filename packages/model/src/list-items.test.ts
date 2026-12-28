import { describe, expect, it } from "vitest";
import { itemFieldsOfKind, listItemValues, mapListItemValues } from "./list-items.js";

const LIST = [
  { id: "a", name: "Rosa", photo: { mediaId: "rosa" } },
  null,
  "text",
  [],
  { name: "Tom" },
  { id: 3, photo: undefined },
];

describe("a list field's items, read one way (#2942)", () => {
  it("gives each value with its item's place and id, whatever else is in the list", () => {
    expect([...listItemValues(LIST, ["name", "photo"])]).toEqual([
      { index: 0, id: "a", field: "name", value: "Rosa" },
      { index: 0, id: "a", field: "photo", value: { mediaId: "rosa" } },
      { index: 4, id: undefined, field: "name", value: "Tom" },
    ]);
    for (const none of [undefined, null, "Rosa", { 0: LIST[0] }]) {
      expect([...listItemValues(none, ["name"])]).toEqual([]);
    }
  });

  it("gives an id to the first item with it only, which is the one found by it", () => {
    const list = [
      { id: "a", name: "1" },
      { id: "a", name: "2" },
      { id: "b", name: "3" },
    ];
    expect([...listItemValues(list, ["name"])].map(({ id }) => id)).toEqual(["a", undefined, "b"]);
  });

  it("gives an item's own values only", () => {
    expect([...listItemValues([{ id: "a" }], ["constructor", "toString"])]).toEqual([]);
  });

  it("names a list's fields of a kind, and none of any other field", () => {
    const fields = { name: { kind: "text" }, photo: { kind: "media" }, bio: { kind: "richtext" } };
    const kinds = new Set(["media", "richtext"]);
    expect(itemFieldsOfKind({ kind: "list", fields }, kinds)).toEqual(["photo", "bio"]);
    expect(itemFieldsOfKind({ kind: "media" }, kinds)).toEqual([]);
  });

  it("changes only what changes", () => {
    const mapped = mapListItemValues(LIST, ["name", "photo"], ({ field, value }) =>
      field === "name" && value === "Tom" ? "Thomas" : value,
    ) as unknown[];
    expect(mapped).toEqual(LIST.with(4, { name: "Thomas" }));
    expect(mapped[0]).toBe(LIST[0]);
    expect(mapListItemValues(LIST, ["name"], ({ value }) => value)).toBe(LIST);
  });

  it("changes two values of one item", () => {
    const item = { id: "a", one: "1", two: "2" };
    expect(mapListItemValues([item], ["one", "two"], ({ value }) => `${value}!`)).toEqual([
      { id: "a", one: "1!", two: "2!" },
    ]);
    expect(item.one).toBe("1");
  });
});
