import type { FrameLocator, Locator, Page } from "@playwright/test";
import type { NodeDoc, ThemeTokens } from "@webforge/model";
import { canvasPageWidth, clickOnCanvas, showDevice } from "./canvas-click.js";
import { boxOf, drag } from "./drag.js";
import { editor } from "./editor.js";
import { addTerms, openPreview, previewAddress } from "./sites.js";
import { expect, type SiteFile, test } from "./test.js";

// A Footer with nothing in its columns (#2983): on the canvas its text and links are where the site
// has them, under the place to add columns, and a column can still be added and dropped into.

/** A site whose Footer has text and two links, in the `variant` layout, and `columns`, with the theme's `spacing`. */
const siteWith = (
  variant: string,
  columns: readonly NodeDoc[] = [],
  spacing: ThemeTokens["spacing"] = "normal",
): SiteFile => ({
  name: "Bakery",
  build: (site) => {
    site.theme.spacing = spacing;
    const terms = addTerms(site);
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
        // A text has nothing to keep apart.
        ...(element === text ? [] : [style.columnGap, style.rowGap]),
        style.padding,
      ].join(" | ");
    };
    const [text, links] = [find("p"), find(".site-footer-links")];
    const each = [...links.querySelectorAll("a")];
    // What keeps the two apart: not the theme's Spacing, where the site's Footer has its own.
    const row = text.parentElement;
    if (row === null) throw new Error("no row");
    const { columnGap, rowGap } = getComputedStyle(row);
    return {
      words: [text, ...each].map((element) => element.textContent?.trim()).join(", "),
      at: {
        text: across(text),
        links: across(links),
        below: links.getBoundingClientRect().top - text.getBoundingClientRect().top,
      },
      styles: [...[text, links, ...each].map(styles), `${columnGap} ${rowGap}`],
    };
  }, variant);

for (const variant of ["columns", "centred"]) {
  for (const [what, columns, spacing] of [
    ["no columns", []],
    ["an empty column", [EMPTY_COLUMN]],
    ["no columns and Roomy spacing", [], "roomy"],
  ] as const) {
    test.describe(`the ${variant} layout with ${what}`, () => {
      test.use({ siteFile: siteWith(variant, columns, spacing) });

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

// An empty column was 0 px wide, with nothing to see or to drop into (#3052).
for (const variant of ["columns", "centred"]) {
  test.describe(`an empty column beside a filled one, in the ${variant} layout`, () => {
    test.use({
      siteFile: siteWith(variant, [
        EMPTY_COLUMN,
        {
          type: "FooterColumn",
          props: {
            id: "filled",
            content: [
              { type: "Heading", props: { id: "title", text: "Visit us" } },
              { type: "MenuLinks", props: { id: "menu" } },
            ],
          },
        },
      ]),
    });

    test("has a width, and takes what's dragged into it", async ({ page }) => {
      const { canvas, addPanelElement, layersRow } = editor(page);
      const columns = canvas.locator(".site-footer-column");
      const [empty, filled] = [columns.first(), columns.last()];
      const middle = async () => {
        const box = await boxOf(empty, "the empty column");
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      await expect(columns).toHaveCount(2);
      for (const device of ["Mobile", "Tablet", "Desktop"] as const) {
        await showDevice(page, device);
        const row = canvas.locator(".site-footer-columns");
        await expect
          .poll(async () => {
            const width = await row.evaluate((each) => each.getBoundingClientRect().width);
            const own = await empty.evaluate((each) => each.getBoundingClientRect().width);
            // Its share of the row: all of it on a phone, and half, less the gap, from there up.
            return own / (device === "Mobile" ? width : width / 2 - 16);
          }, device)
          .toBeCloseTo(1, 2);
      }

      // From the other column: the menu's links, which a press never starts editing.
      const links = (column: Locator) => column.locator("nav");
      await drag(page, links(filled), middle, 0.5, 0.5, empty);
      await expect(links(empty)).toHaveCount(1);
      await expect(links(filled)).toHaveCount(0);
      await page.keyboard.press("ControlOrMeta+z");
      await expect(links(filled)).toHaveCount(1);

      // And from the Add panel, which needs a place chosen on a page with no Section.
      await (await layersRow("Footer column")).click();
      await drag(page, await addPanelElement("Text"), middle, 0.5, 0.5, empty);
      await expect(empty.locator(".site-text")).toHaveCount(1);
    });
  });
}
