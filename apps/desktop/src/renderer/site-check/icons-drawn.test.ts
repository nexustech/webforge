import type { NodeDoc } from "@webforge/model";
import { GROUNDS, OWN_GROUNDS, testNode } from "@webforge/model/testing";
import { hardToRead } from "@webforge/site-check";
import { EDITOR_RENDER_CONTEXT, renderNodesToHtml, siteLibrary } from "@webforge/site-components";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { THEME_PRESETS } from "@webforge/themes";
import { expect, it } from "vitest";

// What Site Check and the Edit panel say of an Icon, against the Icon as it's drawn: here, as neither
// package may load the other's side of it.

const facts = {
  componentOf: (type: string) => CATALOGUE[type],
  valuesOf: ({ props }: NodeDoc) => props,
};

/** Each ground an Icon can be on: its section's, with a Text colour chosen there or none, and its own. */
const PLACED = ["page", "inverse"].flatMap((colors) =>
  [...Object.values(GROUNDS), { lookBackground: "neutral" }].flatMap((ground) =>
    [{}, { lookColor: "[#ffffff]" }, { lookColor: "[#222222]" }].flatMap((colour) =>
      [...OWN_GROUNDS, {}, { lookBackground: "base-100" }, { lookBackground: "base-200/80" }].map(
        (own) => {
          const icon = testNode("Icon", "icon", { ...CATALOGUE.Icon?.defaults, ...own });
          const section = testNode("Section", "section", { ...ground, ...colour, colors });
          return [{ ...section, props: { ...section.props, content: [icon] } }, icon] as const;
        },
      ),
    ),
  ),
);

it("warns of no Icon that's drawn in Brand, on every ground, in every theme (#3009)", () => {
  let [brand, warned] = [0, 0];
  for (const nodes of PLACED) {
    const html = renderNodesToHtml([nodes[0]], siteLibrary, EDITOR_RENDER_CONTEXT);
    const classes = /<svg[^>]* class="([^"]*)"/.exec(html)?.[1]?.split(" ") ?? [];
    expect(classes.length).toBeGreaterThan(0);
    const isBrand = classes.includes("text-primary");
    if (isBrand) brand += 1;
    for (const theme of THEME_PRESETS) {
      for (const found of hardToRead(theme, nodes, facts)) {
        if (found.how === "hovered") continue;
        const where = `${theme.preset}: ${JSON.stringify(nodes[0].props)}`;
        expect(isBrand, where).toBe(false);
        expect(found, where).toMatchObject({ graphic: true, needed: 3 });
        expect(found.ratio, where).toBeLessThan(3);
        warned += 1;
      }
    }
  }
  expect(brand).toBeGreaterThan(20);
  expect(warned).toBeGreaterThan(20);
});
