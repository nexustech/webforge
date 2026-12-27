import { type NodeDoc, ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { catalogueWith, type DrawingsOf, drawnForBuild } from "./catalogue-data.js";
import { catalogueOf } from "./catalogue-of.js";
import { leftOutBy } from "./left-out.js";
import { withStoredComponents } from "./stored-component.js";

const own = testComponent("pricecard0000000");
const library = withStoredComponents(siteLibrary, [own]);
const of = (type: string): NodeDoc => testNode(type, "n");

describe("leftOutBy (#2791)", () => {
  it("says why a build leaves an element out, and nothing for one it draws", () => {
    expect(leftOutBy(library.components, of("Hero"))).toBeUndefined();
    expect(leftOutBy(library.components, of("NoSuchComponent"))).toBe("unknown");
    // A type every object has a property of is one the list lacks too.
    expect(leftOutBy(library.components, of("constructor"))).toBe("unknown");
  });

  it("goes by what each element of the site's own components drew (C5, #2163)", () => {
    const drawings = {
      [ownDrawingKey(own, { text: "Cakes" })]: { html: "<p>Cakes</p>" },
      [ownDrawingKey(own, { text: "Buns" })]: { html: "<p></p>" },
      [ownDrawingKey(own, { text: "Pies" })]: { problem: "untrusted" as const },
    };
    const reasons = (drawingsOf: DrawingsOf | undefined) =>
      ["Cakes", "Buns", "Pies", "Rolls"].map((text) => {
        const node = testNode(own.type, "n", { text });
        const listed = withStoredComponents(siteLibrary, [own], drawingsOf);
        const reason = leftOutBy(listed.components, node);
        // Main's catalogue, which the publish gate reads, says the same.
        expect(leftOutBy(catalogueWith([own], drawingsOf), node)).toBe(reason);
        return reason;
      });

    expect(reasons(drawnForBuild(drawings))).toEqual([undefined, "empty", "untrusted", "values"]);
    // The editor hasn't drawn every one yet, and nothing is said of those.
    expect(reasons(() => () => undefined)).toEqual([undefined, undefined, undefined, undefined]);
    expect(reasons(undefined)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("leaves out one with nothing but a picture gone from Media, or a button with no link (#2163)", () => {
    const card = testComponent("placed0000000000", {
      fields: {
        photo: { kind: "media", label: "Photo" },
        more: { kind: "link", label: "More" },
      },
      defaults: {},
    });
    const drawings = {
      [ownDrawingKey(card, {})]: { html: '<a class="btn">Go</a>' },
      [ownDrawingKey(card, { photo: { mediaId: "cake" } })]: {
        html: '<div class="p-8"><img data-wf-field="photo"></div>',
      },
    };
    const by = (mediaId: string) => {
      const drawnBy = drawnForBuild(drawings, (id) => id === "cake");
      return leftOutBy(
        catalogueWith([card], drawnBy),
        testNode(card.type, "n", { photo: { mediaId } }),
      );
    };

    expect(by("cake")).toBeUndefined();
    expect(by("gone")).toBe("empty");
    // A picture shows nowhere in a button that isn't there.
    const inButton = { html: '<a class="btn"><img data-wf-field="photo"></a>' };
    const cake = { photo: { mediaId: "cake" } };
    const catalogue = catalogueWith([card], () => () => inButton);
    expect(leftOutBy(catalogue, testNode(card.type, "n", cake))).toBe("empty");
  });

  it("says the same by the editor's list, its catalogue and main's, for every component", () => {
    const types = [...Object.keys(library.components), "NoSuchComponent"];
    const by = (kinds: Parameters<typeof leftOutBy>[0]) =>
      types.map((type) => [type, leftOutBy(kinds, of(type))]);

    expect(by(catalogueOf(library))).toEqual(by(library.components));
    expect(by(catalogueWith([own]))).toEqual(by(library.components));
  });
});
