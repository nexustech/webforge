import type { FrameLocator, Page } from "@playwright/test";
import type { NodeDoc, PageId } from "@webforge/model";
import { canvasPageWidth, clickOnCanvas, showDevice } from "./canvas-click.js";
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

/**
 * Where the Footer's text and its links are, from its left edge, and the links from the text: their
 * left edges in the Columns layout, their middles in the Centred one, never how wide their letters
 * are. On Linux, Preview's browser rounds each letter to a whole pixel and the canvas doesn't, so
 * the same text is a pixel or two apart. What sets those widths is read as styles instead.
 */
const layoutOf = (root: Page | FrameLocator, variant: string) =>
  root.locator(".site-footer").evaluate((footer, layout) => {
    const find = (selector: string) => {
      const found = footer.querySelector(selector);
      if (found === null) throw new Error(`no ${selector} in the Footer`);
      return found;
    };
    const { left } = footer.getBoundingClientRect();
    const across = (element: Element) => {
      const box = element.getBoundingClientRect();
      return box.left - left + (layout === "centred" ? box.width / 2 : 0);
    };
    const styles = (element: Element) => {
      const style = getComputedStyle(element);
      return [
        style.fontFamily,
        style.fontSize,
        style.fontWeight,
        style.lineHeight,
        style.letterSpacing,
        style.wordSpacing,
        style.columnGap,
        style.rowGap,
        style.padding,
      ].join(" | ");
    };
    const [text, links] = [find("p"), find(".site-footer-links")];
    const each = [...links.querySelectorAll("a")];
    return {
      words: [text, ...each].map((element) => element.textContent?.trim()).join(", "),
      at: {
        text: across(text),
        links: across(links),
        below: links.getBoundingClientRect().top - text.getBoundingClientRect().top,
      },
      styles: [text, links, ...each].map(styles),
    };
  }, variant);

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
                // The room the canvas has for the page, without its scrollbar: it follows the view.
                const width = await canvasPageWidth(canvas);
                if (device === "Mobile" && width > 600) return `${width} px wide still`;
                await site.setViewportSize({ width, height: 800 });
                const here = await layoutOf(canvas, variant);
                const there = await layoutOf(site, variant);
                const same =
                  here.words === "© Rosa's Bakery, Home, Terms" &&
                  there.words === here.words &&
                  here.styles.join() === there.styles.join() &&
                  Math.abs(here.at.text - there.at.text) <= 1 &&
                  Math.abs(here.at.links - there.at.links) <= 1 &&
                  Math.abs(here.at.below - there.at.below) <= 1;
                return same ? "the same" : JSON.stringify({ width, here, there });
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

  test("takes a column, and a Heading added to it, over its ruled line", async ({ page }) => {
    const { canvas, addFromPanel } = editor(page);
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

    // Into the column just added, which is selected.
    await addFromPanel("Elements", "Heading");

    await expect(column.locator(".site-heading")).toHaveCount(1);
    // Ruled off and styled, its classes compiled with the page's.
    await expect(line).toHaveCSS("border-top-width", "1px");
    await expect(line).toHaveCSS("border-top-style", "solid");
    await expect(line).toHaveCSS("padding-top", "24px");

    // Back, a step at a time, to the form without columns.
    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    await expect(column.locator(".site-heading")).toHaveCount(0);
    await expect(line).toHaveCount(0);
    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    await expect(column).toHaveCount(0);
    await expect(footer.locator(".site-footer-links a")).toHaveCount(2);
  });
});
