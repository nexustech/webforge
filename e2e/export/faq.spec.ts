import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { boxOf } from "./exported-site.js";
import { BESIDE, FAQ_SITE, QUESTIONS } from "./sites/faq.js";
import { expect, openSite, test } from "./test.js";

// The FAQ's and the Accordion's options on an exported site, opened from disk, in each browser: the
// first question open and its icon (#1542), lines (#1606), the title beside the questions (#1607),
// the text and the button (#1608, #1609) and the numbers (#1610).

/** What a visitor sees of each FAQ: its first question isn't published. */
const SEEN = QUESTIONS.slice(1);

const section = (page: Page, title: string) =>
  page
    .locator(".site-faq")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const accordion = (page: Page) => page.locator(".site-accordion-item");
const openIn = (items: Locator) =>
  items.evaluateAll((all) => all.map((item) => item.hasAttribute("open")));

test("opens the first published question, and closes and opens each with the keyboard (#1542)", async ({
  page,
}) => {
  await openSite(page, FAQ_SITE, "index.html");
  const boxes = section(page, "Boxes").locator("details");
  await expect(boxes).toHaveCount(SEEN.length);
  expect(await openIn(boxes)).toEqual([true, false, false]);
  await expect(boxes.first().getByText("Yes, every week.")).toBeVisible();

  await boxes.first().locator("summary").focus();
  await page.keyboard.press("Enter");
  expect(await openIn(boxes)).toEqual([false, false, false]);
  await boxes.nth(1).locator("summary").focus();
  await page.keyboard.press("Space");
  expect(await openIn(boxes)).toEqual([false, true, false]);

  // One open at a time still holds, from the first.
  const items = accordion(page);
  expect(await openIn(items)).toEqual([true, false, false]);
  await items.nth(1).locator("summary").click();
  expect(await openIn(items)).toEqual([false, true, false]);
});

test("turns the arrow, or changes the plus for a minus, of the open one alone (#1542)", async ({
  page,
}) => {
  await openSite(page, FAQ_SITE, "index.html");
  // With less motion, as this page is: daisyUI turns the arrow only for the others.
  const turn = (item: Locator) =>
    item.locator("summary").evaluate((summary) => {
      const { a, b } = new DOMMatrix(getComputedStyle(summary, "::after").transform);
      return Math.round((Math.atan2(b, a) * 180) / Math.PI);
    });
  for (const title of ["Boxes", "Icon before"]) {
    const items = section(page, title).locator("details");
    const [open, closed] = [await turn(items.first()), await turn(items.nth(1))];
    expect(Math.abs(open - closed), title).toBe(180);
  }
  for (const items of [section(page, "Lines").locator("details"), accordion(page)]) {
    for (const [index, shown] of [
      [0, [false, true]],
      [1, [true, false]],
    ] as const) {
      const icons = items.nth(index).locator("summary svg");
      expect(await Promise.all([0, 1].map((nth) => icons.nth(nth).isVisible()))).toEqual(shown);
    }
  }
});

test("numbers the questions a visitor sees, unheard, as nothing in their names is (#1610)", async ({
  page,
}) => {
  await openSite(page, FAQ_SITE, "index.html");
  // Each number is drawn before its question, and starts again in each section.
  for (const title of ["Boxes", "Lines", "Columns", "Answers"]) {
    const numbers = section(page, title).locator(".site-faq-number");
    await expect(numbers).toHaveCount(SEEN.length);
    for (const number of await numbers.all()) {
      expect((await boxOf(number)).width, title).toBeGreaterThan(8);
      expect(await number.evaluate((one) => getComputedStyle(one, "::before").content)).toBe(
        "counter(question, decimal-leading-zero)",
      );
    }
    const spoken = await section(page, title).ariaSnapshot();
    for (const question of SEEN) expect(spoken, title).toContain(question);
    expect(spoken, title).not.toMatch(/\b0\d\b|[+−]/);
  }
});

test("rings the question with the focus in the colour of its text, on any Background (#1606)", async ({
  page,
}) => {
  await openSite(page, FAQ_SITE, "index.html");
  for (const title of ["Lines", "Reversed", "Coloured"]) {
    const question = section(page, title).locator("details").nth(1);
    await question.locator("summary").focus();
    await page.keyboard.press("Shift");
    await expect(question, title).toHaveCSS("outline-style", "solid");
    const { ring, text } = await question.evaluate((one) => {
      const { outlineColor, color } = getComputedStyle(one);
      return { ring: outlineColor, text: color };
    });
    expect(ring, title).toBe(text);
  }
});

for (const [width, columns] of [
  [1366, 2],
  [768, 2],
  [375, 1],
  [320, 1],
] as const) {
  test(`draws a line over and under each question, and none twice, at ${width} px (#1606)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 768 });
    await openSite(page, FAQ_SITE, "index.html");
    const bordersOf = (title: string) =>
      section(page, title)
        .locator(".site-faq-item")
        .evaluateAll((items) =>
          items.map((item) => {
            const { borderTopWidth, borderBottomWidth } = getComputedStyle(item);
            return [borderTopWidth, borderBottomWidth].map((side) => Number.parseFloat(side) > 0);
          }),
        );
    const top = [true, true];
    const rest = [false, true];
    expect(await bordersOf("Lines")).toEqual([top, rest, rest]);
    expect(await bordersOf("Answers")).toEqual([top, rest, rest]);
    expect(await bordersOf("Columns")).toEqual([top, columns === 2 ? top : rest, rest]);
    const four = await bordersOf("Four in columns");
    expect(four).toEqual([top, columns === 2 ? top : rest, rest, rest]);

    // Nothing on the page is wider than the window, a long word included.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}

for (const [width, beside] of [
  [1920, true],
  [1366, true],
  [1024, true],
  [960, false],
  [375, false],
] as const) {
  test(`puts the title ${beside ? "beside" : "above"} the questions at ${width} px (#1607)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 768 });
    await openSite(page, FAQ_SITE, "index.html");
    const faq = section(page, BESIDE);
    const heading = faq.getByRole("heading", { name: BESIDE });
    const title = await boxOf(heading);
    // Its word breaks in its column, rather than run over the questions.
    expect(await heading.evaluate((one) => one.scrollWidth - one.clientWidth)).toBeLessThanOrEqual(
      0,
    );
    const text = await boxOf(faq.getByText("What people ask us most."));
    const first = await boxOf(faq.locator("details").first());
    const last = await boxOf(faq.locator("details").last());
    const line = await boxOf(faq.getByText("Still have a question?"));
    const button = await boxOf(faq.getByRole("link", { name: "Get in touch" }));

    expect(text.y).toBeGreaterThan(title.y);
    expect(button.y).toBeGreaterThan(line.y);
    if (beside) {
      expect(first.x).toBeGreaterThan(title.x + title.width);
      expect(Math.abs(first.y - title.y)).toBeLessThan(24);
      // The button is under the title and its text, not under the questions.
      expect(line.x).toBeCloseTo(title.x, 0);
      expect(line.y).toBeGreaterThan(text.y + text.height - 1);
      expect(line.y - (text.y + text.height)).toBeLessThan(80);
    } else {
      expect(first.x).toBeCloseTo(title.x, 0);
      expect(first.y).toBeGreaterThan(text.y + text.height);
      expect(line.y).toBeGreaterThan(last.y + last.height);
    }
  });
}

test("passes axe with every option on", async ({ page }) => {
  await openSite(page, FAQ_SITE, "index.html");
  await expect(page.locator(".site-faq")).toHaveCount(9);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});
