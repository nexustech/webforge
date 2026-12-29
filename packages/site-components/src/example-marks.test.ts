import { fieldNameSchema, itemExampleKey, nodeDocSchema } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { ITEM_ID_MAX } from "./field-values.js";

/** The longest length `takes` takes. */
function longest(takes: (length: number) => boolean): number {
  let length = 1;
  while (length < 1000 && takes(length + 1)) length += 1;
  return length;
}

// An example's mark on an item's text is named by the list, the item's id and the field (#2942).
describe("the longest name a list item's mark can have", () => {
  it("is one a site's file takes, each limit read from where it's kept", () => {
    const field = longest((length) => fieldNameSchema.safeParse("a".repeat(length)).success);
    const mark = itemExampleKey("a".repeat(field), "i".repeat(ITEM_ID_MAX), "b".repeat(field));
    const node = (name: string) => ({
      type: "Text",
      props: { id: "t", examples: { [name]: true } },
    });
    expect(nodeDocSchema.safeParse(node(mark)).success).toBe(true);
    expect(nodeDocSchema.safeParse(node("a".repeat(1000))).success).toBe(false);
  });

  it("covers Webforge's own lists, whose names no schema checks", () => {
    const names = Object.values(siteLibrary.components).flatMap(({ fields }) =>
      Object.entries(fields).flatMap(([name, field]) =>
        field.kind === "list" ? [name, ...Object.keys(field.fields)] : [],
      ),
    );
    expect(names).toContain("options");
    for (const name of names) expect(fieldNameSchema.safeParse(name).success, name).toBe(true);
  });
});
