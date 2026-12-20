import type { Page } from "@playwright/test";
import { HIDING_HEADER_SITE } from "./sites/hiding-header.js";
import { expect, openSite, test } from "./test.js";

// A Header that hides on the way down (HH-7) on an exported site, opened from disk: out of view as
// the visitor scrolls down, back as they scroll up, at once for a visitor who asks for less motion,
// and simply sticky without the script.

const header = (page: Page) => page.locator("header.site-header");

/** Where the Header's bottom edge is now: 0 or less once it has slid out of view. */
const bottom = (page: Page) =>
  header(page).evaluate((element) => element.getBoundingClientRect().bottom);

/**
 * Scrolls by `by` pixels, down or (negative) up, with the mouse wheel as a visitor does or by
 * script, and waits for the scroll to end: macOS animates the wheel's. It has ended once the page
 * has moved that way and two reads in a row agree. A test that ends soon after its scroll scrolls
 * by script: WebKit's browser on macOS can crash as a page closes soon after a wheel's scroll
 * (#2667).
 */
async function scroll(page: Page, by: number, input: "wheel" | "script" = "wheel"): Promise<void> {
  const scrollY = () => page.evaluate(() => window.scrollY);
  const start = await scrollY();
  if (input === "wheel") {
    await page.mouse.move(200, 300);
    await page.mouse.wheel(0, by);
  } else {
    await page.evaluate((y) => window.scrollBy(0, y), by);
  }
  let last = Number.NaN;
  await expect
    .poll(async () => {
      const now = await scrollY();
      const ended = Math.sign(now - start) === Math.sign(by) && now === last;
      last = now;
      return ended;
    })
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
});

test("hides on the way down, and comes back on the way up and at the top", async ({ page }) => {
  await openSite(page, HIDING_HEADER_SITE, "index.html");
  await expect(header(page)).not.toHaveAttribute("data-hidden");

  await scroll(page, 500);
  await expect(header(page)).toHaveAttribute("data-hidden", "");
  await expect.poll(() => bottom(page)).toBeLessThanOrEqual(0);

  await scroll(page, -200);
  await expect(header(page)).not.toHaveAttribute("data-hidden");
  await expect
    .poll(() => header(page).evaluate((element) => element.getBoundingClientRect().top))
    .toBe(0);

  await scroll(page, 300);
  await expect(header(page)).toHaveAttribute("data-hidden", "");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(header(page)).not.toHaveAttribute("data-hidden");
});

test.describe("for a visitor who asks for less motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("goes and comes back without sliding", async ({ page }) => {
    await openSite(page, HIDING_HEADER_SITE, "index.html");
    expect(
      await header(page).evaluate((element) => getComputedStyle(element).transitionProperty),
    ).toBe("none");

    await scroll(page, 500, "script");
    await expect(header(page)).toHaveAttribute("data-hidden", "");
    // Out of view at once, with nothing in between.
    expect(await bottom(page)).toBeLessThanOrEqual(0);
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("stays at the top, as a sticky Header does", async ({ page }) => {
    await openSite(page, HIDING_HEADER_SITE, "index.html");
    await scroll(page, 500, "script");
    await expect(header(page)).not.toHaveAttribute("data-hidden");
    expect(await header(page).evaluate((element) => element.getBoundingClientRect().top)).toBe(0);
  });
});

test("stays in view while the phone menu is open", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openSite(page, HIDING_HEADER_SITE, "index.html");
  const menu = header(page).locator("details.site-menu");
  await menu.locator(":scope > summary").click();
  await expect(menu).toHaveAttribute("open", "");

  await scroll(page, 400, "script");
  await expect(header(page)).not.toHaveAttribute("data-hidden");
  expect(await header(page).evaluate((element) => element.getBoundingClientRect().top)).toBe(0);
});

test("keeps an anchor's section in view, not under the Header", async ({ page }) => {
  await openSite(page, HIDING_HEADER_SITE, "index.html", "#questions");
  const target = page.locator("#questions");
  await expect(target).toBeInViewport();
  // Below the Header where it shows, and in view where it has slid away.
  await expect
    .poll(async () => ((await target.boundingBox())?.y ?? -1) - Math.max(0, await bottom(page)))
    .toBeGreaterThanOrEqual(-1);
});
