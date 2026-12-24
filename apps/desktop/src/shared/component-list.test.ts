import { testComponent } from "@webforge/model/testing";
import { siteLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { componentsFor } from "./component-list.js";

describe("componentsFor (#2158, C1)", () => {
  it("is Webforge's own list for a site with no components of its own", () => {
    expect(componentsFor({ components: {} })).toBe(siteLibrary);
    expect(componentsFor({})).toBe(siteLibrary);
  });

  it("adds the site's own, the same list while its part is the same object", () => {
    const components = { badge00000000000: testComponent("badge00000000000", { label: "Badge" }) };
    const list = componentsFor({ components });

    expect(list.components["custom:badge00000000000"]?.label).toBe("Badge");
    expect(list.components.Hero).toBeDefined();
    // Every document change asks again: an unchanged part makes nothing again.
    expect(componentsFor({ components })).toBe(list);
    // A new part of the same components is a new list, named alike for the export's page cache.
    const again = componentsFor({ components: { ...components } });
    expect(again).not.toBe(list);
    expect(again.key).toBe(list.key);
  });
});
