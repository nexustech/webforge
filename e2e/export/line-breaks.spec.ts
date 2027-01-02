import type { Locator } from "@playwright/test";
import { LINE_BREAKS_SITE, PARAGRAPH, TITLE } from "./sites/line-breaks.js";
import { expect, openSite, test } from "./test.js";

// Where lines break in titles and body text on an exported site (#1923), in each browser: a title's
// are about as long as each other, and a paragraph's last has more than one word where the browser
// knows how. Each text is drawn at every width from wide to narrow, as where its lines break
// depends on the browser's letters.

test.beforeEach(async ({ page }) => {
  await openSite(page, LINE_BREAKS_SITE, "index.html");
  await page.evaluate(() => document.fonts.ready);
});

/** The words of each line of `text`, at each width it's drawn at, as it is and as it'd be without the rule. */
const linesOf = (text: Locator) =>
  text.evaluate((element) => {
    const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
    if (!(words instanceof Text)) throw new Error("no words");
    const range = document.createRange();
    const read = () => {
      const lines: number[] = [];
      let top = Number.NEGATIVE_INFINITY;
      for (const { 0: word, index } of words.data.matchAll(/\S+/g)) {
        range.setStart(words, index);
        range.setEnd(words, index + word.length);
        const box = range.getBoundingClientRect();
        if (box.top > top + 5) lines.push(0);
        lines[lines.length - 1] = (lines.at(-1) ?? 0) + 1;
        top = Math.max(top, box.top);
      }
      return lines;
    };
    const sizes = [];
    for (let width = 240; width <= 640; width += 8) {
      element.style.width = `${width}px`;
      element.style.removeProperty("text-wrap-style");
      const drawn = read();
      element.style.setProperty("text-wrap-style", "auto");
      sizes.push({ drawn, before: read() });
    }
    return sizes;
  });
const endsAlone = (lines: readonly number[]) => lines.length > 1 && lines.at(-1) === 1;

test("breaks a title into even lines, and as many as before", async ({ page }) => {
  const sizes = await linesOf(page.locator("h2").filter({ hasText: TITLE }).first());
  const alone = sizes.filter(({ before }) => endsAlone(before));
  // The title was chosen to end on one word without the rule.
  expect(alone.length).toBeGreaterThan(3);
  expect(alone.filter(({ drawn }) => endsAlone(drawn)).length).toBeLessThan(alone.length / 2);
  for (const { drawn, before } of sizes) expect(drawn).toHaveLength(before.length);
});

test("keeps a word from ending a paragraph alone, where the browser knows how", async ({
  page,
}) => {
  const sizes = await linesOf(page.locator("p").filter({ hasText: PARAGRAPH }).first());
  const alone = sizes.filter(({ before }) => endsAlone(before));
  expect(alone.length).toBeGreaterThan(0);
  const still = alone.filter(({ drawn }) => endsAlone(drawn)).length;
  // Firefox doesn't yet, and breaks it as it always has.
  const knows = await page.evaluate(() => CSS.supports("text-wrap-style", "pretty"));
  expect(still).toBe(knows ? 0 : alone.length);
});

test("leaves a button as it was, and on one line what the person keeps on one", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await expect(page.locator(".btn").filter({ hasText: TITLE })).toHaveCSS(
    "text-wrap-style",
    "auto",
  );
  // By a class on the text itself, and by one on the section round a title.
  const oneLine = [
    page.locator("p").filter({ hasText: PARAGRAPH }).nth(1),
    page.locator("h2").filter({ hasText: TITLE }).nth(1),
  ];
  for (const text of oneLine) {
    const lines = await text.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].map(({ top }) => top)).size;
    });
    expect(lines).toBe(1);
  }
});
