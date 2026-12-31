import type { Locator, Page } from "@playwright/test";
import { QUOTE_SITE } from "./sites/quote.js";
import { expect, openSite, test } from "./test.js";

// Quotes (#1533) and quotations in a text (#3143) on an exported site, in each browser: the line at
// a quote's side, which quotations have it, and whose colour it's in.

test.beforeEach(async ({ page }) => {
  await openSite(page, QUOTE_SITE, "index.html");
});

/** The site's Quotes, in the order its page has them: an exported element keeps no id. */
const QUOTES = ["line", "mark", "centre", "long-word", "on-brand"] as const;
const quoteOf = (page: Page, which: (typeof QUOTES)[number]) =>
  page.locator(".site-quote").nth(QUOTES.indexOf(which));
const figureOf = (page: Page, which: (typeof QUOTES)[number]) =>
  quoteOf(page, which).locator("figure");

/** The line at `element`'s start, the space after it, and its colour beside the text's. */
const lineOf = (element: Locator) =>
  element.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      width: style.borderInlineStartWidth,
      other: style.borderInlineEndWidth,
      indent: Number.parseFloat(style.paddingInlineStart),
      asText: style.borderInlineStartColor === style.color,
    };
  });

test("draws a quotation in a text with a Quote's line, in the text's colour (#3143)", async ({
  page,
}) => {
  const quote = figureOf(page, "line");
  const onBrand = figureOf(page, "on-brand");
  const said = page.locator("blockquote").filter({ hasText: "In a text" });
  const line = await lineOf(quote);
  expect(line).toMatchObject({ width: "4px", other: "0px", asText: false });
  expect(line.indent).toBeGreaterThan(16);
  await expect(said).toHaveCount(2);
  expect(await lineOf(said.first())).toEqual({ ...line, asText: true });
  // On a Background, where the main colour can't be read, a Quote's is in the text's colour too.
  expect(await lineOf(said.last())).toEqual({ ...line, asText: true });
  expect(await lineOf(onBrand)).toEqual({ ...line, asText: true });
});

test("adds no line to a quotation that Custom Code or the site's own component wrote, nor a second to a Quote", async ({
  page,
}) => {
  const theirs = page.locator("blockquote").filter({ hasText: "Theirs" });
  // Two from each.
  await expect(theirs).toHaveCount(4);
  const ofQuotes = page.locator("figure > blockquote");
  for (const quotation of [...(await theirs.all()), ...(await ofQuotes.all())]) {
    expect(await lineOf(quotation)).toMatchObject({ width: "0px", indent: 0 });
  }
});

test("keeps the line beside the words: centred, right to left, and round a very long word", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  // The figure is as wide as its words, in the middle.
  const middle = (element: Locator) =>
    element.evaluate((node) => {
      const { left, width } = node.getBoundingClientRect();
      return { at: left + width / 2, width };
    });
  const [around, centred] = [
    await middle(quoteOf(page, "centre")),
    await middle(figureOf(page, "centre")),
  ];
  expect(centred.width).toBeLessThan(around.width - 40);
  expect(Math.abs(centred.at - around.at)).toBeLessThanOrEqual(1);
  // The long word breaks, and pushes nothing sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
  for (const quotation of [
    figureOf(page, "line"),
    page.locator("blockquote").filter({ hasText: "In a text" }).first(),
  ]) {
    await expect(quotation).toHaveCSS("border-right-width", "4px");
    await expect(quotation).toHaveCSS("border-left-width", "0px");
  }
});

test("prints a Quote's line in the main colour, as paper has no Background", async ({ page }) => {
  const colour = (which: "line" | "on-brand") =>
    figureOf(page, which).evaluate((node) => getComputedStyle(node).borderInlineStartColor);
  const main = await colour("line");
  expect(await colour("on-brand")).not.toBe(main);
  await page.emulateMedia({ media: "print" });
  expect(await colour("on-brand")).toBe(main);
});
