import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { ANIMATED_SITE_DIR } from "./exported-site.js";
import { expect, test } from "./test.js";

// The theme's Animations (5.44, MO-1) on an exported site, opened from disk: the fixture's home page
// with no entrance of its own anywhere, the theme on Lively and its "Fresh every day" Section set to
// None. The page's other own sections follow the theme, never what a section holds (its FAQ, inside
// the first Section); the first in view never hides, and nothing moves for a visitor who prefers
// reduced motion.

const url = (page: string) => pathToFileURL(join(ANIMATED_SITE_DIR, page)).href;

/** The page's own section (not one inside another) holding the heading `name`. */
const pageSection = (page: Page, name: string) =>
  page.locator("main > section", { has: page.getByRole("heading", { name }) });
const opacity = (section: Locator) =>
  section.evaluate((element) => getComputedStyle(element).opacity);

test.describe("entrance animations: the theme's Animations (5.44, MO-1)", () => {
  // About motion itself: sections moving in as visitors see them (#1493).
  test.use({ motion: true, reducedMotion: "no-preference" });

  test("never hides the section in view as the page opens, though it follows the theme", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));
    const hero = page.locator(".site-hero");

    await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
    await expect(hero).toHaveAttribute("data-wf-entrance", "slideUp");
    await expect(hero).toHaveAttribute("data-wf-shown", "");
    expect(await opacity(hero)).toBe("1");
  });

  test("slides a section that follows the theme up as it is scrolled to, and never one set to None", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));
    const order = pageSection(page, "Order a cake");
    const fresh = pageSection(page, "Fresh every day");

    await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
    await expect(order).toHaveAttribute("data-wf-entrance", "slideUp");
    await expect(order).not.toHaveAttribute("data-wf-shown");
    expect(await opacity(order)).toBe("0");
    // None stays still, below the fold too: a page's own section, with nothing around it to move.
    await expect(fresh).toHaveCount(1);
    await expect(fresh).not.toHaveAttribute("data-wf-entrance");
    expect(await opacity(fresh)).toBe("1");

    await order.scrollIntoViewIfNeeded();
    await expect(order).toHaveAttribute("data-wf-shown", "");
    await expect.poll(() => opacity(order)).toBe("1");
  });

  test("moves a section, never what it holds as well: the FAQ inside it follows it, not the theme", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));
    const intro = pageSection(page, "Our bakery");

    await expect(intro).toHaveAttribute("data-wf-entrance", "slideUp");
    await expect(intro.locator("section.site-faq")).toHaveCount(1);
    await expect(intro.locator("[data-wf-entrance]")).toHaveCount(0);
  });

  test("shows everything at once for a visitor who prefers reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));

    await expect(page.locator("html")).not.toHaveAttribute("data-wf-animate");
    expect(await opacity(pageSection(page, "Order a cake"))).toBe("1");
  });
});
