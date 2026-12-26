import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE } from "./catalogue-data.js";
import { catalogueOf } from "./catalogue-of.js";
import { defineComponent, withComponents } from "./define.js";
import { EXTRA_LABEL, EXTRA_TYPE, extraLibrary } from "./testing.js";

describe("catalogueOf (#2158)", () => {
  it("is the file's catalogue itself for Webforge's own list", () => {
    expect(catalogueOf(siteLibrary)).toBe(CATALOGUE);
  });

  it("works out the file's catalogue from a list of the same components", () => {
    // A new list, so nothing is taken from the file: what `pnpm catalogue-data` wrote agrees.
    const same = withComponents(siteLibrary, {});
    expect(same).not.toBe(siteLibrary);
    expect(catalogueOf(same)).toEqual(CATALOGUE);
  });

  it("names a list's own component, and the slots that take its place offer it", () => {
    const catalogue = catalogueOf(extraLibrary);
    expect(catalogue[EXTRA_TYPE]?.label).toBe(EXTRA_LABEL);
    expect(catalogue[EXTRA_TYPE]?.place).toBe("element");
    expect(Object.keys(catalogue[EXTRA_TYPE]?.fields ?? {})).toContain("note");
    expect(CATALOGUE[EXTRA_TYPE]).toBeUndefined();
    // A Section's content takes every element, the list's own too (ADR 0005).
    const content = catalogue.Section?.fields.content;
    expect(content?.kind === "slot" ? content.allow : undefined).toContain(EXTRA_TYPE);
    const builtIn = CATALOGUE.Section?.fields.content;
    expect(builtIn?.kind === "slot" ? builtIn.allow : undefined).not.toContain(EXTRA_TYPE);
  });

  it("works a list's catalogue out once", () => {
    expect(catalogueOf(extraLibrary)).toBe(catalogueOf(extraLibrary));
  });

  it("refuses a component with part of the Appearance group, as the file's test does", () => {
    const def = defineComponent({
      label: "Half styled",
      icon: "star",
      fields: { note: { kind: "text", label: "Note" } },
      defaults: { note: "" },
      render: () => null,
    });
    const { lookFont: _font, ...partial } = def.fields;
    const library = withComponents(siteLibrary, { HalfStyled: { ...def, fields: partial } });
    expect(() => catalogueOf(library)).toThrow();
  });
});
