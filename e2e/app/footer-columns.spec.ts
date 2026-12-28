import type { FrameLocator, Page } from "@playwright/test";
import type { NodeDoc, PageId } from "@webforge/model";
import { clickOnCanvas, showDevice } from "./canvas-click.js";
import { drag } from "./drag.js";
import { editor } from "./editor.js";
import { openPreview, previewAddress } from "./sites.js";
import { expect, type SiteFile, test } from "./test.js";

// A Footer with nothing in its columns (#2983): on the canvas its text and links are where the site
// has them, under the place to add columns, and a column can still be added and dropped into.

/** A site whose Footer has text and two links, in the `variant` layout, and `columns`. */
const siteWith = (variant: string, columns: readonly NodeDoc[] = []): SiteFile => ({
  name: "Bakery",
  build: (site) => {
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const terms = "terms" as PageId;
    site.pages[terms] = { ...structuredClone(home), id: terms, slug: "terms", title: "Terms" };
    site.pageOrder.splice(1, 0, terms);
    site.layout.footer = [
      {
        type: "Footer",
        props: {
          id: "footer",
          text: "© Rosa's Bakery",
          variant,
          columns: structuredClone(columns) as NodeDoc[],
          links: [site.homePageId, terms],
        },
      },
    ];
  },
});

const EMPTY_COLUMN: NodeDoc = { type: "FooterColumn", props: { id: "column", content: [] } };

/** Where the Footer's text and its links are: from its left edge, and the links from the text. */
const places = (root: Page | FrameLocator) =>
  root.locator(".site-footer").evaluate((footer) => {
    const box = (selector: string) => {
      const found = footer.querySelector(selector);
      if (found === null) throw new Error(`no ${selector} in the Footer`);
      return found.getBoundingClientRect();
    };
    const [text, links] = [box("p"), box(".site-footer-links")];
    const { left } = footer.getBoundingClientRect();
    return {
      words: footer.querySelector("p")?.textContent,
      links: footer.querySelectorAll(".site-footer-links a").length,
      text: { left: text.left - left, width: text.width },
      nav: { left: links.left - left, width: links.width, below: links.top - text.top },
    };
  });

for (const variant of ["columns", "centred"]) {
  for (const [what, columns] of [
    ["no columns", []],
    ["an empty column", [EMPTY_COLUMN]],
  ] as const) {
    test.describe(`the ${variant} layout with ${what}`, () => {
      test.use({ siteFile: siteWith(variant, columns) });

      test("has its text and links where Preview has them", async ({ app, page, browser }) => {
        const { canvas } = editor(page);
        await expect(canvas.locator(".site-footer-links a")).toHaveCount(2);
        await expect(canvas.locator(".site-footer-column")).toHaveCount(columns.length);
        const address = await previewAddress(app, page);
        const preview = await browser.newContext();
        try {
          const site = await preview.newPage();
          await openPreview(site, address);
          for (const device of ["Desktop", "Mobile"] as const) {
            await showDevice(page, device);
            await expect
              .poll(async () => {
                // At the width the canvas has the page at, which follows the view chosen.
                const width = await canvas.locator("body").evaluate(() => window.innerWidth);
                if (device === "Mobile" && width > 600) return `${width} px wide still`;
                await site.setViewportSize({ width, height: 800 });
                const [here, there] = [await places(canvas), await places(site)];
                if (here.words !== "© Rosa's Bakery" || here.links !== 2) return "no Footer drawn";
                if (there.words !== here.words || there.links !== 2) return "no Footer in Preview";
                const apart = [
                  here.text.left - there.text.left,
                  here.text.width - there.text.width,
                  here.nav.left - there.nav.left,
                  here.nav.width - there.nav.width,
                  here.nav.below - there.nav.below,
                ];
                // Two builds of Chromium, whose text can be a fraction apart.
                return apart.every((each) => Math.abs(each) <= 1)
                  ? "the same"
                  : JSON.stringify({ width, here, there });
              }, device)
              .toBe("the same");
          }
        } finally {
          await preview.close();
        }
      });
    });
  }
}

test.describe("a Footer with no columns", () => {
  test.use({ siteFile: siteWith("columns") });

  test("takes a column, and a Heading dropped into it, over its ruled line", async ({ page }) => {
    const { canvas, left } = editor(page);
    const footer = canvas.locator(".site-footer");
    const line = footer.locator(".site-footer-line");
    const column = footer.locator(".site-footer-column");
    await page.getByRole("radio", { name: "Design", exact: true }).click();
    await expect(footer.locator(".site-footer-links a")).toHaveCount(2);
    await expect(line).toHaveCount(0);

    // Its edge, not its text: clicking the text edits it.
    await clickOnCanvas(footer, { position: { x: 4, y: 4 } });
    await page
      .getByRole("toolbar", { name: "Selected element" })
      .getByRole("button", { name: "Add column", exact: true })
      .click();
    await expect(column).toHaveCount(1);
    await expect(line).toHaveCount(0);

    await left.getByRole("tab", { name: "Add" }).click();
    await left.getByRole("tab", { name: "Elements" }).click();
    await column.scrollIntoViewIfNeeded();
    const middle = async () => {
      const box = await column.boundingBox();
      if (box === null) throw new Error("the column has no box");
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const heading = left.getByRole("button", { name: "Heading", exact: true });
    await drag(page, heading, middle, 0.5, 0.5, column);

    await expect(column.locator(".site-heading")).toHaveCount(1);
    // Ruled off and styled, its classes compiled with the page's.
    await expect(line).toHaveCSS("border-top-width", "1px");
    await expect(line).toHaveCSS("border-top-style", "solid");
    await expect(line).toHaveCSS("padding-top", "24px");

    // Back, a step at a time, to the form without columns.
    await page.getByRole("banner").getByRole("button", { name: /^Undo/ }).click();
    await expect(column.locator(".site-heading")).toHaveCount(0);
    await expect(line).toHaveCount(0);
    await page.getByRole("banner").getByRole("button", { name: /^Undo/ }).click();
    await expect(column).toHaveCount(0);
    await expect(footer.locator(".site-footer-links a")).toHaveCount(2);
  });
});
