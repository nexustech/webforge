import type { NodeDoc } from "@webforge/model";
import { GROUNDS, OWN_GROUNDS, testNode } from "@webforge/model/testing";
import { hardToRead } from "@webforge/site-check";
import { EDITOR_RENDER_CONTEXT, renderNodesToHtml, siteLibrary } from "@webforge/site-components";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { contrastRatio, resolveColorRef, THEME_PRESETS } from "@webforge/themes";
import { expect, it } from "vitest";

// What Site Check and the Edit panel say of an Icon, against the Icon as it's drawn: here, as neither
// package may load the other's side of it.

const facts = {
  componentOf: (type: string) => CATALOGUE[type],
  valuesOf: ({ props }: NodeDoc) => props,
};

/** An Icon with `own` in a section with `values`: the section, and the Icon in it. */
const iconIn = (
  values: Readonly<Record<string, unknown>>,
  own: Readonly<Record<string, unknown>>,
) => {
  const icon = testNode("Icon", "icon", { ...CATALOGUE.Icon?.defaults, ...own });
  const section = testNode("Section", "section", values);
  return [{ ...section, props: { ...section.props, content: [icon] } }, icon] as const;
};

/** The classes the Icon of `nodes` is drawn with. */
const drawnClasses = (nodes: ReturnType<typeof iconIn>): string[] => {
  const html = renderNodesToHtml([nodes[0]], siteLibrary, EDITOR_RENDER_CONTEXT);
  const classes = /<svg[^>]* class="([^"]*)"/.exec(html)?.[1]?.split(" ") ?? [];
  expect(classes.length).toBeGreaterThan(0);
  return classes;
};

/** Each ground an Icon can be on: its section's, with a Text colour chosen there or none, and its own. */
const PLACED = ["page", "inverse"].flatMap((colors) =>
  [...Object.values(GROUNDS), { lookBackground: "neutral" }].flatMap((ground) =>
    [{}, { lookColor: "[#ffffff]" }, { lookColor: "[#222222]" }].flatMap((colour) =>
      [...OWN_GROUNDS, {}, { lookBackground: "base-100" }, { lookBackground: "base-200/80" }].map(
        (own) => iconIn({ ...ground, ...colour, colors }, own),
      ),
    ),
  ),
);

it("warns of no Icon that's drawn in Brand, on every ground, in every theme (#3009)", () => {
  let [brand, warned] = [0, 0];
  for (const nodes of PLACED) {
    const isBrand = drawnClasses(nodes).includes("text-primary");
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

it("warns of an Icon with the pointer on it by the colour it's drawn in then, and only then (#3091)", () => {
  let [brand, warned, quiet] = [0, 0, 0];
  for (const section of [{}, { lookBackground: "primary" }, { lookColor: "[#ffffff]" }]) {
    for (const lookHoverColor of ["base-100", "neutral", "[#bbbbbb]"]) {
      for (const lookColor of [undefined, "[#ffffff]", "[#222222]"]) {
        for (const ground of [{}, { lookBackground: "primary" }]) {
          const own = { ...ground, lookHoverColor, ...(lookColor && { lookColor }) };
          const nodes = iconIn(section, own);
          const classes = drawnClasses(nodes);
          // A Text colour of its own is marked to win; else it's in the last said of it.
          const chosen = classes.find((name) => /^text-\[#\w+\]!$/.test(name));
          expect(chosen).toBe(lookColor === undefined ? undefined : `text-${lookColor}!`);
          const inBrand =
            (classes.find((name) => name.startsWith("hover:text-")) ??
              classes.find((name) => name.startsWith("text-"))) ===
            (classes.some((name) => name.startsWith("hover:text-"))
              ? "hover:text-primary"
              : "text-primary");
          for (const theme of THEME_PRESETS) {
            const found = hardToRead(theme, nodes, facts).filter(({ how }) => how === "hovered");
            const where = `${theme.preset}: ${JSON.stringify([section, own])}`;
            if (lookColor === undefined) {
              if (!inBrand) continue;
              expect(found, where).toEqual([]);
              brand += 1;
              continue;
            }
            const [ink, under] = [lookColor, lookHoverColor].map(
              (ref) => resolveColorRef(theme, ref, "ground", "colors")?.color,
            );
            if (ink === undefined || under === undefined) throw new Error("No such colour");
            const isLost = contrastRatio(ink, under) < 3;
            expect(found.length, where).toBe(isLost ? 1 : 0);
            if (isLost) {
              expect(found[0], where).toMatchObject({ graphic: true, needed: 3 });
              warned += 1;
            } else quiet += 1;
          }
        }
      }
    }
  }
  expect(Math.min(brand, warned, quiet)).toBeGreaterThan(50);
});
