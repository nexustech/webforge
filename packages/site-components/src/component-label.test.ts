import { testComponent } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE, catalogueWith } from "./catalogue-data.js";
import { componentIcon } from "./component-label.js";
import { isIconName } from "./icons.js";
import { withStoredComponents } from "./stored-component.js";

describe("componentIcon (#1753)", () => {
  it("gives a kind its own icon, from the list or the catalogue made of it", () => {
    expect(componentIcon(siteLibrary.components, "Hero")).toBe("layout-template");
    expect(componentIcon(CATALOGUE, "Hero")).toBe("layout-template");
  });

  it("has an icon of its own for every kind Webforge has, and every preset", () => {
    const icons = Object.entries(siteLibrary.components).flatMap(([type, def]) => [
      componentIcon(siteLibrary.components, type),
      ...(def.presets ?? []).map((preset) => preset.icon),
    ]);

    expect(new Set(icons).size).toBe(icons.length);
    expect(icons.filter((icon) => !isIconName(icon))).toEqual([]);
    // Neither is a kind's: they say it's a site's own, or one this version doesn't have.
    expect(icons).not.toContain("puzzle");
    expect(icons).not.toContain("square-dashed");
  });

  it("gives every one of a site's own components the same, whatever it is called", () => {
    const own = [testComponent("openingtimes0000"), testComponent("pricecard0000000")];
    for (const { type } of own) {
      expect(componentIcon(withStoredComponents(siteLibrary, own).components, type)).toBe("puzzle");
      expect(componentIcon(catalogueWith(own), type)).toBe("puzzle");
    }
  });

  it("says a kind the list lacks is one, never an object's own property", () => {
    for (const type of ["FromANewerVersion", "constructor"]) {
      expect(componentIcon(siteLibrary.components, type), type).toBe("square-dashed");
    }
  });
});
