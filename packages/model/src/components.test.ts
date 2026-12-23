import { describe, expect, it } from "vitest";
import v26Site from "../test/fixtures/v26/site.json" with { type: "json" };
import {
  COMPONENT_SOURCE_MAX,
  componentsDocSchema,
  isStoredComponentType,
  storedComponentSchema,
  storedComponentType,
} from "./components.js";
import type { ComponentId } from "./ids.js";
import { siteDocSchema } from "./site-doc.js";
import { testSite } from "./testing.js";

const stored = Object.values(v26Site.components)[0];
if (stored === undefined) throw new Error("The format 26 fixture has a component");

/** The fixture's component with `changes` over it, its descriptor's over its own. */
const withChanges = (
  changes: Record<string, unknown>,
  descriptor: Record<string, unknown> = {},
) => ({
  ...stored,
  ...changes,
  descriptor: { ...stored.descriptor, ...descriptor },
});

/** The messages `component` is refused with, none for one that passes. */
const refusals = (component: unknown): string[] => {
  const parsed = storedComponentSchema.safeParse(component);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};

describe("a site's own component, as its file keeps it (C1, ADR 0028 point 6)", () => {
  it("reads the format 26 fixture's component as it is", () => {
    expect(storedComponentSchema.parse(stored)).toEqual(stored);
    expect(componentsDocSchema.parse(v26Site.components)).toEqual(v26Site.components);
  });

  it("is placed by a type of its own, `custom:<id>`, apart from Webforge's types", () => {
    const id = "pricecard0000000" as ComponentId;

    expect(storedComponentType(id)).toBe("custom:pricecard0000000");
    expect(isStoredComponentType(storedComponentType(id))).toBe(true);
    expect(
      ["Heading", "Hero", "SharedSection", "custom", "Custom:x"].map(isStoredComponentType),
    ).toEqual([false, false, false, false, false]);
  });

  it("refuses a type that isn't made of its id: another component's, or a built-in one", () => {
    for (const type of ["custom:someoneelse00000", "Heading", "pricecard0000000"]) {
      expect(refusals(withChanges({ type })), type).toEqual([
        "A component's type is made of its id",
      ]);
    }
  });

  it("refuses an id that isn't one", () => {
    expect(refusals(withChanges({ id: "__proto__", type: "custom:__proto__" }))).not.toEqual([]);
  });

  it("bounds its source, as the file is outside input", () => {
    expect(refusals(withChanges({ source: "x".repeat(COMPONENT_SOURCE_MAX) }))).toEqual([]);
    expect(refusals(withChanges({ source: "x".repeat(COMPONENT_SOURCE_MAX + 1) }))).not.toEqual([]);
  });

  it("names the contract version it was written for, from 1", () => {
    expect(refusals(withChanges({ contract: 2 }))).toEqual([]);
    for (const contract of [0, 1.5, "1"]) {
      expect(refusals(withChanges({ contract })), String(contract)).not.toEqual([]);
    }
  });

  it("is a section or an element, with a name of some text", () => {
    expect(refusals(withChanges({}, { place: "element" }))).toEqual([]);
    for (const place of ["layout", "child", "page"]) {
      expect(refusals(withChanges({}, { place })), place).not.toEqual([]);
    }
    for (const label of ["", "   ", "x".repeat(101)]) {
      expect(refusals(withChanges({}, { label })), JSON.stringify(label)).not.toEqual([]);
    }
    expect(refusals(withChanges({}, { category: " " }))).toEqual(["A name has some text"]);
  });

  it("keeps a name as written, spaces and all", () => {
    const parsed = storedComponentSchema.parse(withChanges({}, { label: " Price card " }));

    expect(parsed.descriptor.label).toBe(" Price card ");
  });

  it("describes each field as the catalogue does, refusing a field of no kind it knows", () => {
    const select = {
      kind: "select",
      label: "Size",
      options: [{ label: "Small", value: "s" }],
    };

    expect(refusals(withChanges({}, { fields: { size: select }, defaults: {} }))).toEqual([]);
    expect(
      refusals(withChanges({}, { fields: { size: { kind: "select", label: "Size" } } })),
    ).not.toEqual([]);
    expect(
      refusals(withChanges({}, { fields: { size: { kind: "video", label: "Size" } } })),
    ).not.toEqual([]);
  });

  it("leaves out slots, code, a box's spacing and pages: no drops inside, no code an AI sets (S19)", () => {
    const kinds = {
      slot: { kind: "slot", label: "Content" },
      code: { kind: "code", label: "Code" },
      box: { kind: "box", label: "Padding", property: "padding" },
      pages: { kind: "pages", label: "Pages", from: "all" },
    };
    for (const [name, field] of Object.entries(kinds)) {
      expect(refusals(withChanges({}, { fields: { [name]: field }, defaults: {} })), name).toEqual([
        "A component's own field can't be of this kind",
      ]);
    }
  });

  it("refuses a field named as Webforge names every element's own props, or not as a field is", () => {
    // Each has a field's form: only being Webforge's refuses it.
    for (const name of ["id", "layerName", "hidden", "note", "examples", "advanced", "bindings"]) {
      const fields = { [name]: { kind: "text", label: "Text" } };
      expect(refusals(withChanges({}, { fields, defaults: {} })), name).not.toEqual([]);
    }
    const own = { titleText: { kind: "text", label: "Text" } };
    expect(refusals(withChanges({}, { fields: own, defaults: {} }))).toEqual([]);
    for (const name of ["Title", "my-title", "1st"]) {
      const fields = { [name]: { kind: "text", label: "Text" } };
      expect(refusals(withChanges({}, { fields, defaults: {} })), name).not.toEqual([]);
    }
  });

  it("has defaults only for its fields", () => {
    expect(refusals(withChanges({}, { defaults: { colour: "red" } }))).toEqual([
      "A default is for one of its fields",
    ]);
  });

  it("bounds its fields, in number and in length", () => {
    const many = Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [`field${index}`, { kind: "toggle", label: "On" }]),
    );
    expect(refusals(withChanges({}, { fields: many, defaults: {} }))).toEqual([
      "A component has at most 100 fields",
    ]);
    const long = { kind: "text", label: "x".repeat(100_000) };
    expect(refusals(withChanges({}, { fields: { title: long }, defaults: {} }))).toEqual([
      "The component's fields are too long",
    ]);
  });

  it("is kept in a site under its own id, which a site with another's refuses", () => {
    const components = componentsDocSchema.parse({ pricecard0000000: stored });
    expect(siteDocSchema.safeParse(testSite([], { components })).success).toBe(true);

    // The record's schema reads each component alone; the site checks its key.
    const elsewhere = componentsDocSchema.parse({ someoneelse00000: stored });
    const misplaced = siteDocSchema.safeParse(testSite([], { components: elsewhere }));
    expect(misplaced.success).toBe(false);
    expect(misplaced.error?.issues.map((issue) => issue.path)).toEqual([
      ["components", "someoneelse00000", "id"],
    ]);
  });

  it("is none in a new site", () => {
    expect(testSite().components).toEqual({});
  });
});
