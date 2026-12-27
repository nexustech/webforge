import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { boxOf } from "./exported-site.js";
import { LINES, PRICING_SITE } from "./sites/pricing.js";
import { expect, openSite, test } from "./test.js";

// Pricing's options on an exported site, opened from disk, in each browser: ticks and a single plan
// across the width (#1589), a description (#1590), a note (#1591), a highlighted plan in reversed
// colours (#1592), and an icon or an image (#1593).

/** The Pricing section titled `title`. */
const section = (page: Page, title: string) =>
  page.locator(".site-pricing").filter({ has: page.getByRole("heading", { name: title }) });

const plansOf = (pricing: Locator) => pricing.locator(".site-pricing-plan");

/** The tick before each of `items`, as the browser draws it. */
const tickOf = (item: Locator) =>
  item.evaluate((li) => {
    const { content, width, backgroundColor, maskImage } = getComputedStyle(li, "::before");
    return {
      content,
      width: Number.parseFloat(width),
      backgroundColor,
      mask: maskImage !== "none",
    };
  });

/** The CSS colour `colour` as it comes out on `locator`'s element (`var(--color-primary)`). */
const colourOf = (locator: Locator, colour: string) =>
  locator.evaluate((element, value) => {
    const probe = document.createElement("i");
    probe.style.color = value;
    element.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, colour);

test("marks each line of a bulleted list with a tick, and leaves its text alone (#1589)", async ({
  page,
  browserName,
}) => {
  await openSite(page, PRICING_SITE, "index.html");
  const plan = plansOf(section(page, "Ticks")).first();
  const bulleted = plan.locator("ul > li");
  await expect(bulleted).toHaveCount(6);
  const brand = await colourOf(plan, "var(--color-primary)");
  for (const item of await bulleted.all()) {
    const tick = await tickOf(item);
    expect(tick).toMatchObject({ content: '""', backgroundColor: brand, mask: true });
    expect(tick.width).toBeGreaterThan(10);
  }
  // A numbered list keeps its numbers.
  const numbered = plan.locator("ol > li").first();
  expect((await tickOf(numbered)).content).toBe("none");
  await expect(plan.locator("ol")).toHaveCSS("list-style-type", "decimal");

  // Still a list, whose items a screen reader reads as their text and nothing else.
  const spoken = await plan.getByRole("list").first().ariaSnapshot();
  expect(spoken).toMatch(/^- list:/);
  const said = spoken.replace(/[^\p{L}\s,]/gu, " ").replace(/\s+/g, " ");
  const words = said
    .replace(/\b(?:list|listitem|paragraph)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  expect(words).toBe(LINES.join(" "));

  // Kept on paper, and in the system's text colour in a visitor's high-contrast colours.
  await expect
    .poll(() =>
      bulleted
        .first()
        .evaluate((li) => getComputedStyle(li, "::before").getPropertyValue("print-color-adjust")),
    )
    .toBe("exact");
  if (browserName !== "webkit") {
    await page.emulateMedia({ forcedColors: "active" });
    const forced = await tickOf(bulleted.first());
    expect(forced.backgroundColor).toBe(await colourOf(page.locator("body"), "CanvasText"));
  }
});

for (const [width, wide] of [
  [1366, true],
  [960, true],
  [375, false],
] as const) {
  test(`draws a single plan across its section, and several as cards, at ${width} px (#1589)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 768 });
    await openSite(page, PRICING_SITE, "index.html");
    const one = section(page, "One plan");
    const plan = plansOf(one);
    const row = await boxOf(one.locator(".wf-one-plan"));
    const card = await boxOf(plan);
    expect(card.width).toBeCloseTo(row.width, 0);

    const name = await boxOf(plan.locator("h2, h3").first());
    const details = await boxOf(plan.locator(".site-pricing-details"));
    const button = await boxOf(plan.getByRole("link"));
    if (wide) {
      // Beside the name and the price, twice as wide, the button still under them.
      expect(details.x).toBeGreaterThan(name.x + name.width);
      expect(details.width / name.width).toBeCloseTo(2, 1);
      expect(button.x).toBeCloseTo(name.x, 0);
      expect(button.y).toBeGreaterThan(name.y);
    } else {
      expect(details.x).toBeCloseTo(name.x, 0);
      expect(button.y).toBeGreaterThan(details.y + details.height);
    }
    const lefts = await plan
      .locator(".site-pricing-details > div > ul > li")
      .evaluateAll((items) => [
        ...new Set(items.map((item) => Math.round(item.getBoundingClientRect().left))),
      ]);
    expect(lefts).toHaveLength(wide ? 2 : 1);

    // With two, each is a card as wide as one of three, or as the phone.
    const two = await boxOf(plansOf(section(page, "Two plans")).first());
    expect(two.width / row.width).toBeCloseTo(wide ? 0.32 : 1, 1);

    // Nothing on the page is wider than the window, a long name and price included.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test("gives a single plan with nothing under What's included the whole width (#1589)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openSite(page, PRICING_SITE, "index.html");
  const plan = plansOf(section(page, "Nothing listed"));
  const card = await boxOf(plan);
  const name = await boxOf(plan.locator("h2, h3").first());
  // As wide as the card, but for its padding and border.
  expect(card.width - name.width).toBeLessThan(60);

  // Beside an image, which keeps the third it's fetched for, as wide as what it leaves.
  const pictured = plansOf(section(page, "Only a picture"));
  const image = await boxOf(pictured.getByRole("img", { name: "A garden" }));
  const beside = await boxOf(pictured.locator("h2, h3").first());
  const button = await boxOf(pictured.getByRole("link"));
  expect(beside.width / image.width).toBeCloseTo(2, 1);
  expect(beside.x).toBeGreaterThan(image.x + image.width);
  expect(beside.y).toBeCloseTo(image.y, 0);
  expect(button.x).toBeCloseTo(beside.x, 0);
});

test("draws a highlighted plan in the other palette, its colours alone (#1592)", async ({
  page,
}) => {
  await openSite(page, PRICING_SITE, "index.html");
  const onPage = section(page, "On the page");
  const reversed = section(page, "In a Reversed section");
  const NAMES = [
    "--color-base-100",
    "--color-base-content",
    "--color-primary",
    "--color-primary-300",
    "--wf-color-primary-300",
    "--wf-color-own-sky",
    "--wf-color-own-sky-300",
  ];
  const palette = (locator: Locator) =>
    Promise.all(NAMES.map(async (name) => [name, await colourOf(locator, `var(${name})`)]));
  const pages = await palette(onPage);
  const inverse = await palette(reversed);
  expect(inverse).not.toEqual(pages);

  for (const [pricing, own, other] of [
    [onPage, pages, inverse],
    [reversed, inverse, pages],
  ] as const) {
    const plain = plansOf(pricing).nth(0);
    const highlighted = plansOf(pricing).nth(1);
    expect(await palette(plain)).toEqual(own);
    expect(await palette(highlighted)).toEqual(other);
    const drawn = await highlighted.evaluate((card) => {
      const { backgroundColor, color } = getComputedStyle(card);
      return { backgroundColor, color };
    });
    expect(drawn).toEqual({
      backgroundColor: await colourOf(highlighted, "var(--color-base-100)"),
      color: await colourOf(highlighted, "var(--color-base-content)"),
    });
    // The hover its section gives every card: naming the theme on one would set it to Fast.
    const timing = (card: Locator) =>
      card.evaluate((element) => {
        const { transitionDuration, transitionTimingFunction } = getComputedStyle(element);
        return { transitionDuration, transitionTimingFunction };
      });
    expect(await timing(highlighted)).toEqual(await timing(plain));
  }
});

test("shows a plan's image as WebP with a fallback and its alt text, or its icon (#1593)", async ({
  page,
}) => {
  await openSite(page, PRICING_SITE, "index.html");
  for (const title of ["On the page", "Price list"]) {
    const plans = plansOf(section(page, title));
    await expect(plans.nth(0).locator("svg")).toHaveCount(1);
    await expect(plans.nth(0).locator("img")).toHaveCount(0);
    const image = plans.nth(1).getByRole("img", { name: "A garden" });
    await expect(image).toBeVisible();
    await expect(plans.nth(1).locator('source[type="image/webp"]')).toHaveCount(1);
    await expect(image).toHaveAttribute("src", /\.(?:png|jpg)$/);
    // Small beside the name in a list; as wide as its card, less the padding, in a card.
    const { width, height } = await boxOf(image);
    expect(width / height).toBeCloseTo(title === "Price list" ? 1 : 4 / 3, 1);
    if (title === "Price list") expect(width).toBeCloseTo(64, 0);
    await expect(plans.nth(2).locator("svg, img")).toHaveCount(0);
  }
});

test("passes axe with every option, on the page and reversed", async ({ page }) => {
  await openSite(page, PRICING_SITE, "index.html");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});
