import { LOOK_FIELDS, type NodeDoc } from "@webforge/model";
import {
  appearanceBoxClasses,
  type RenderContext,
  renderNodesToHtml,
  siteLibrary,
} from "@webforge/site-components";
import { filledNode, KIND_CONTEXT } from "@webforge/site-components/testing";
import { describe, expect, it } from "vitest";
import { drawnOnCanvas } from "./drawn-on-canvas.test-helper.js";

// Phase 3's exit (spec/04, #622): a kind's look in the theme (3.12, CT-1) restyles every kind, on
// the canvas as in the export. For each kind that holds a look, its shadow from the look draws on an
// item that sets none itself, and an item's own shadow wins over it.

/** Every kind in the catalogue that holds a look, with its fields. */
const KINDS = Object.entries(siteLibrary.components).filter(([, def]) =>
  Object.keys(def.fields).some((name) => (LOOK_FIELDS as readonly string[]).includes(name)),
);

/** The shadow the look gives, and the one an item sets itself instead. */
const FROM_LOOK = appearanceBoxClasses({ lookShadow: "large" });
const OWN = appearanceBoxClasses({ lookShadow: "small" });

/** The context with `type`'s look in the theme, a large shadow, in which every kind draws. */
const lookFor = (type: string): RenderContext => ({
  ...KIND_CONTEXT,
  looks: { [type]: { lookShadow: "large" } },
});

/** `node` drawn as the export draws it. */
const exported = (node: NodeDoc, context: RenderContext) =>
  renderNodesToHtml([node], siteLibrary, context);

describe("a kind's look, for every kind that holds one (3.12, #622)", () => {
  it("is checked for every section and element", () => {
    expect(KINDS.length).toBeGreaterThan(25);
    expect(FROM_LOOK).not.toBe(OWN);
  });

  describe.each(KINDS.map(([type]) => type))("%s", (type) => {
    it.each([
      ["in the export", exported],
      ["on the canvas", drawnOnCanvas],
    ])(
      "draws its look on an item without its own value, and not on one with its own, %s",
      (_where, draw) => {
        const context = lookFor(type);

        expect(draw(filledNode(type), context)).toContain(FROM_LOOK);
        const own = draw(filledNode(type, { lookShadow: "small" }), context);
        expect(own).toContain(OWN);
        expect(own).not.toContain(FROM_LOOK);
      },
    );
  });
});
