import { basename } from "node:path";
import type { Page } from "@playwright/test";
import { AA_LARGE, srgbContrast } from "@webforge/themes";
import { colourReader } from "../drawn-colour.js";
import { type Kind, readRings } from "./ring-reader.js";
import { GROUND_SITES, MARKS_SITES, MARKS_THEMED_SITES } from "./sites/box-text.js";
import { CAROUSEL_SITE } from "./sites/carousel.js";
import { JOINED_SITE } from "./sites/joined.js";
import { OWN_COMPONENT_SITE } from "./sites/own-component.js";
import { expect, openSite, test } from "./test.js";

// What a visitor's keyboard is on, and where they type, seen on every Background (#3087, #3093): as
// each browser draws them. The sums for every colour there is are packages/themes' seen-parts.test.ts.

/** The sites Chromium alone reads: a theme each, whose rings are the same rule. */
const THEMED: readonly object[] = [GROUND_SITES[1], ...MARKS_THEMED_SITES];

const PAGES = [
  ...GROUND_SITES.map((site) => ({ site, paths: site.pages })),
  ...[...MARKS_SITES, ...MARKS_THEMED_SITES].map((site) => ({ site, paths: ["index.html"] })),
  { site: CAROUSEL_SITE, paths: ["index.html"] },
  { site: JOINED_SITE, paths: ["index.html"] },
  { site: OWN_COMPONENT_SITE, paths: ["index.html"] },
];

/** The kinds of control, and how many of each the pages have between them at least. */
const read: Partial<Record<Kind, number>> = {};

for (const { site, paths } of PAGES) {
  for (const path of paths) {
    test(`shows what the keyboard is on, whatever is behind it, in ${basename(site.dir)}/${path} (#3087)`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== "export-chromium" && THEMED.includes(site),
        "Chromium reads every theme; the others, one",
      );
      await openSite(page, site, path);
      const rings = await readRings(page);
      for (const [kind, count] of Object.entries(rings.read) as [Kind, number][]) {
        read[kind] = (read[kind] ?? 0) + count;
      }
      console.log(basename(site.dir), path, JSON.stringify(rings.read));
      expect(rings.failures).toEqual([]);
    });
  }
}

/**
 * What's wrong with the fields on the page, and how many it has: each is filled, with an edge that's
 * told from its fill.
 */
async function readFields(page: Page) {
  const pixel = await colourReader(page);
  const fields = await page.evaluate(
    (pixel) =>
      [...document.querySelectorAll(".input, .textarea, .select, .checkbox")]
        .filter((field) => field.checkVisibility())
        .map((field) => {
          const { backgroundColor, borderTopColor, borderTopWidth } = getComputedStyle(field);
          const [fill, edge] = [pixel(backgroundColor), pixel(borderTopColor)];
          const solid = fill[3] === 255 && edge[3] === 255;
          const section = field.closest("section, footer")?.className.split(" ").slice(0, 2);
          return {
            fill,
            edge,
            solid,
            width: borderTopWidth,
            where: `${field.className} in ${section}`,
          };
        }),
    pixel,
  );
  const srgb = ([r, g, b]: readonly number[]) => ({
    r: (r ?? 0) / 255,
    g: (g ?? 0) / 255,
    b: (b ?? 0) / 255,
  });
  const failures = fields.flatMap(({ fill, edge, solid, width, where }) => {
    const contrast = srgbContrast(srgb(edge), srgb(fill));
    return solid && Number.parseFloat(width) >= 1 && contrast >= AA_LARGE
      ? []
      : [`${where}: ${width} at ${contrast.toFixed(2)}:1${solid ? "" : ", see-through"}`];
  });
  return { failures: [...new Set(failures)], read: fields.length };
}

for (const site of [...GROUND_SITES, ...MARKS_SITES]) {
  test(`draws an edge round every field that's told from what's in it, in ${basename(site.dir)} (#3093)`, async ({
    page,
  }) => {
    await openSite(page, site, "index.html");
    const fields = await readFields(page);
    expect(fields.read).toBeGreaterThan(10);
    expect(fields.failures).toEqual([]);
  });
}

test("lets the site's own stylesheet draw a ring of its own (#3087)", async ({ page }) => {
  await openSite(page, MARKS_SITES[0] ?? JOINED_SITE, "index.html");
  await page.addStyleTag({
    content: ".btn:focus-visible { outline: 4px dotted red; box-shadow: none; }",
  });
  const button = page.locator("main .btn:visible").first();
  await page.keyboard.press("Tab");
  await button.focus();
  await expect(button).toHaveCSS(
    "outline",
    /rgb\(255, 0, 0\) dotted 4px|4px dotted rgb\(255, 0, 0\)/,
  );
  await expect(button).toHaveCSS("box-shadow", "none");
});
