import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import { ANIMATED_SITE_DIR } from "./exported-site.js";
import { expect, test } from "./test.js";

// The theme's Animations (5.44, MO-1) on an exported site, opened from disk: the fixture's home page
// with no entrance of its own anywhere, the theme on Lively and its FAQ set to None. Every other
// section follows the theme; the first in view never hides, and nothing moves for a visitor who
// prefers reduced motion.

const url = (page: string) => pathToFileURL(join(ANIMATED_SITE_DIR, page)).href;

/** The section of kind `kind` (its `site-<kind>` class): the FAQ sits inside a Section. */
const sectionOf = (page: Page, kind: "cta" | "faq") => page.locator(`section.site-${kind}`);
const opacity = (section: ReturnType<typeof sectionOf>) =>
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
    const order = sectionOf(page, "cta");
    const questions = sectionOf(page, "faq");

    await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
    await expect(order).toHaveAttribute("data-wf-entrance", "slideUp");
    await expect(order).not.toHaveAttribute("data-wf-shown");
    expect(await opacity(order)).toBe("0");
    // None stays still, below the fold too.
    await expect(questions).not.toHaveAttribute("data-wf-entrance");
    expect(await opacity(questions)).toBe("1");

    await order.scrollIntoViewIfNeeded();
    await expect(order).toHaveAttribute("data-wf-shown", "");
    await expect.poll(() => opacity(order)).toBe("1");
  });

  test("shows everything at once for a visitor who prefers reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));

    await expect(page.locator("html")).not.toHaveAttribute("data-wf-animate");
    expect(await opacity(sectionOf(page, "cta"))).toBe("1");
  });
});
