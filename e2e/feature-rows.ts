import type { Locator } from "@playwright/test";
import { type NodeDoc, PICTURE_PLACE_CLASS } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { slugOf } from "./slug.js";

// Features in rows (#1635), for the app's canvas and the exported site alike: sections whose images
// take turns on either side of the text, and where each row's image is drawn.

/** Each feature of a section: whether it has an image. */
type Images = readonly boolean[];

/** A Features section in rows, titled to find it by, its images the Media picture `shop`. */
export const rowsSection = (
  title: string,
  images: Images,
  props: Readonly<Record<string, unknown>> = {},
): NodeDoc =>
  testNode("Features", `rows-${slugOf(title)}`, {
    variant: "rows",
    contentWidth: "wide",
    title,
    text: "<p>What we do.</p>",
    items: images.map((has, index) =>
      testNode("Feature", `${slugOf(title)}-${index}`, {
        icon: "clock",
        title: `Geschwindigkeitsbegrenzung ${index + 1}`,
        text: "<p>Baked before dawn from flour milled down the road, and sold by noon.</p>",
        ...(has ? { image: { mediaId: "shop", alt: `Photo ${index + 1}` } } : {}),
      }),
    ),
    ...props,
  });

/** Where a row's image is: beside its text, above it, below it, or nowhere. */
type Side = "left" | "right" | "above" | "below" | "none";

/** A section's rows as drawn: each image's side, and whether anything is cut off or overlaps. */
type Rows = { readonly sides: Side[]; readonly faults: string[] };

/** Each section's rows in `root` (a page, or the canvas's frame), by its title. */
export function featureRows(root: { locator(selector: string): Locator }) {
  return root.locator("body").evaluate((body, placeClass) => {
    const sections: Record<string, Rows> = {};
    for (const row of body.querySelectorAll<HTMLElement>(".site-feature")) {
      const section = row.closest("section");
      const named = section?.querySelector("h1, h2")?.textContent?.trim() ?? "?";
      const rows = sections[named] ?? { sides: [], faults: [] };
      sections[named] = rows;
      const title = row.querySelector("h2, h3");
      const words = title?.parentElement?.getBoundingClientRect();
      // The image, or the place the canvas shows for one.
      const place = row.classList.contains(placeClass) ? row.lastElementChild : null;
      const picture = (row.querySelector("img") ?? place)?.getBoundingClientRect();
      if (words === undefined || title === null) throw new Error(`${named}: a row without a title`);
      const across = row.getBoundingClientRect();
      const nth = `row ${rows.sides.length + 1}`;
      if (title.scrollWidth > title.clientWidth) rows.faults.push(`${nth}: its title is cut off`);
      if (picture === undefined || picture.width === 0) {
        rows.sides.push("none");
        continue;
      }
      if (picture.left < across.left - 1 || picture.right > across.right + 1) {
        rows.faults.push(`${nth}: its image leaves the row`);
      }
      const side = (
        [
          ["left", picture.right <= words.left],
          ["right", picture.left >= words.right],
          ["above", picture.bottom <= words.top],
          ["below", picture.top >= words.bottom],
        ] as const
      ).find(([, is]) => is)?.[0];
      if (side === undefined) rows.faults.push(`${nth}: its image is on its text`);
      rows.sides.push(side ?? "none");
    }
    return sections;
  }, PICTURE_PLACE_CLASS);
}
