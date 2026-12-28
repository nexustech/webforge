import { testNode } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { catalogueOf } from "./catalogue-of.js";
import { type ComponentLibrary, fieldsHiddenBy } from "./component-def.js";
import { defineComponent } from "./define.js";
import { hiddenFieldsOf, hideableFieldsOf } from "./hidden-fields.js";
import { mediaUsedBy } from "./render-static.js";

// Fields hidden by the values of others, as data (`hidesWhen`, #1635): one form that hides while
// they match and one that hides unless they do, by the element's own values and by its parent's.

const row = defineComponent({
  label: "Row",
  icon: "star",
  place: "child",
  fields: {
    ends: {
      kind: "select",
      label: "Ends in",
      options: [
        { label: "A button", value: "button" },
        { label: "A form", value: "form" },
      ],
    },
    buttonLabel: { kind: "text", label: "Button text" },
    address: { kind: "text", label: "Form address" },
    image: { kind: "media", label: "Image" },
    icon: { kind: "text", label: "Icon" },
  },
  defaults: { ends: "button" },
  hidesWhen: {
    buttonLabel: { when: { ends: "form" } },
    address: { unless: { ends: "form" } },
    image: { unless: { layout: "rows" }, of: "parent" },
    icon: { when: { layout: "rows" }, of: "parent" },
  },
  render: () => null,
});

const list = defineComponent({
  label: "List",
  icon: "star",
  fields: {
    layout: {
      kind: "select",
      label: "Layout",
      options: [
        { label: "Cards", value: "cards" },
        { label: "Rows", value: "rows" },
      ],
    },
    items: { kind: "slot", label: "Items", allow: ["Row"] },
  },
  defaults: { layout: "cards", items: [] },
  render: () => null,
});

const library: ComponentLibrary = { components: { List: list, Row: row } };

const own = (values: Record<string, unknown>) =>
  [...fieldsHiddenBy(row, values)].filter((name) => Object.hasOwn(row.hidesWhen ?? {}, name));
const inList = (layout: string) =>
  [
    ...fieldsHiddenBy(
      row,
      { ...row.defaults },
      { menuLinksToSections: false, parent: { type: "List", values: { layout } } },
    ),
  ].filter((name) => name === "image" || name === "icon");

describe("hidesWhen (#1635)", () => {
  it("hides a field while the element's own values match, or unless they do", () => {
    expect(own({ ends: "button" })).toEqual(["address"]);
    expect(own({ ends: "form" })).toEqual(["buttonLabel"]);
  });

  it("counts a value not set as its default", () => {
    expect(own({})).toEqual(["address"]);
  });

  it("hides a field by its parent's values, and none by a parent that isn't known", () => {
    expect(inList("cards")).toEqual(["image"]);
    expect(inList("rows")).toEqual(["icon"]);
    expect(own({ ends: "form" })).not.toContain("image");
    expect(own({ ends: "form" })).not.toContain("icon");
  });

  it("hides them alike as data, and says which can be hidden", () => {
    const data = catalogueOf(library).Row;
    if (data === undefined) throw new Error("No Row");
    const hidden = hiddenFieldsOf(
      data,
      { ...data.defaults },
      { type: "List", values: { layout: "cards" } },
    );

    expect(hidden.has("address")).toBe(true);
    expect(hidden.has("image")).toBe(true);
    expect(hidden.has("buttonLabel")).toBe(false);
    for (const name of Object.keys(row.hidesWhen ?? {})) {
      expect(hideableFieldsOf(data).has(name), name).toBe(true);
    }
  });

  it("leaves a hidden picture out of the export, by the layout of the parent holding it", () => {
    const page = (props: Record<string, unknown>) => [
      testNode("List", "list", {
        ...props,
        items: [testNode("Row", "one", { image: { mediaId: "oven" } })],
      }),
    ];

    expect([...mediaUsedBy(page({ layout: "rows" }), library)]).toEqual(["oven"]);
    expect([...mediaUsedBy(page({}), library)]).toEqual([]);
  });
});
