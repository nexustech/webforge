import { ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { leftOutBy, siteLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { componentsFor, componentsToBuild } from "./component-list.js";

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

describe("componentsToBuild (C5, #2163)", () => {
  it("finds what was drawn for a picture there is, and for one gone from Media as for none", () => {
    const card = testComponent("placed0000000000", {
      fields: { photo: { kind: "media", label: "Photo" } },
      defaults: {},
    });
    const photo = (mediaId: string) => ({ photo: { mediaId } });
    const drawings = {
      [ownDrawingKey(card, {})]: { problem: "code" as const },
      [ownDrawingKey(card, photo("cake"))]: { html: "<p>Cake</p>" },
    };
    const components = { [card.id]: card };
    const items = [{ id: "cake" }, { id: "menu", kind: "file" }];
    const asSite = Object.fromEntries(items.map((item) => [item.id, item]));
    for (const media of [items, asSite]) {
      const { components: list } = componentsToBuild({ components, drawings, media });
      const reason = (id: string) => leftOutBy(list, testNode(card.type, "n", photo(id)));
      expect([reason("cake"), reason("gone"), reason("menu")]).toEqual([undefined, "code", "code"]);
    }
  });
});
