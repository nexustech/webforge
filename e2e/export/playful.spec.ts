import type { Locator } from "@playwright/test";
import { boxOf, sideways } from "./exported-site.js";
import { PLAYFUL_SITE } from "./sites/playful.js";
import { expect, openSite, test } from "./test.js";

// The playful look on an exported site, opened from disk, in each browser: what stands at an angle
// never makes the page scroll sideways (#1572), and tags and cards take the theme's three colours in
// turn, past what isn't published and a highlighted plan (#1571, #1574).

/** Each of `items`' own fill and text colour, as the browser draws it. */
const coloursOf = (items: Locator) =>
  items.evaluateAll((all) =>
    all.map((item) => {
      const { backgroundColor, color } = getComputedStyle(item);
      return `${backgroundColor} under ${color}`;
    }),
  );

for (const width of [320, 375, 1366]) {
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 768 } });

    test("never scrolls sideways for a tilt or a long tag", async ({ page }) => {
      await openSite(page, PLAYFUL_SITE, "index.html");
      const turned = page.locator(".wf-tilted");
      await expect(turned).toHaveCount(6);
      // Turned, and past the page's own edge, or there'd be nothing to cut off.
      const edges = await turned.evaluateAll((all) =>
        all.map((each) => ({
          turn: getComputedStyle(each).rotate,
          left: each.getBoundingClientRect().left,
        })),
      );
      expect(edges.map(({ turn }) => turn)).toEqual(
        ["-2deg", "2deg"].flatMap((turn) => [turn, turn, turn]),
      );
      expect(Math.min(...edges.map(({ left }) => left))).toBeLessThan(0);
      expect(await sideways(page)).toBe(0);
      await page.evaluate(() => window.scrollTo(200, 0));
      expect(await page.evaluate(() => window.scrollX)).toBe(0);
    });
  });
}

test("gives tags and cards the three colours in turn, a fourth starting again", async ({
  page,
}) => {
  await openSite(page, PLAYFUL_SITE, "index.html");
  const [one, two, three, ...rest] = await coloursOf(
    page.locator(".site-list").first().locator("li"),
  );
  expect(new Set([one, two, three]).size).toBe(3);
  expect(rest).toEqual([one]);
  // The cards take the same three, in the same order.
  expect(await coloursOf(page.locator("li.wf-card"))).toEqual([one, two, three, one]);
  const plans = page.locator(".wf-card-turns > .wf-turned-card", { hasText: "£10" });
  expect(await coloursOf(plans)).toEqual([one, two, three]);
  await expect(page.getByText("Highlighted")).toBeVisible();
});

test("starts its tags where its text starts, with no list's indent", async ({ page }) => {
  await openSite(page, PLAYFUL_SITE, "index.html");
  const list = page.locator(".site-list").first();
  const [round, tag] = [await boxOf(list), await boxOf(list.locator("li").first())];
  expect(tag.x).toBeCloseTo(round.x, 0);
  expect(tag.y).toBeCloseTo(round.y, 0);
});

test.describe("as a visitor points at it", () => {
  test.use({ motion: true, reducedMotion: "no-preference" });

  test("straightens a tilted button whose hover is a tilt", async ({ page }) => {
    await openSite(page, PLAYFUL_SITE, "index.html");
    const button = page.getByRole("link", { name: "Book a table" }).first();
    const turn = () => button.evaluate((link) => getComputedStyle(link).rotate);
    expect(await turn()).toBe("-2deg");
    await button.hover();
    await expect.poll(turn).toBe("0deg");
  });
});
