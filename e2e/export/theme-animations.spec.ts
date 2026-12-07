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

test.describe("staggered cards: the theme's Animations on Lively (5.45, MO-1)", () => {
  test.use({ motion: true, reducedMotion: "no-preference" });

  /** Seven cards of Features, below the fold at 1280 × 600. */
  const features = (page: Page) => pageSection(page, "Same height, 7 cards");
  /** Each card's or plan's opacity in `section`. */
  const opacities = (section: Locator, item: string) =>
    section
      .locator(item)
      .evaluateAll((items) => items.map((each) => getComputedStyle(each).opacity));

  test("brings a section's cards in one after another, 500 ms apart at most, then leaves them be", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));
    const section = features(page);
    await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
    // Waiting with its section: hidden until it shows.
    expect(await opacities(section, ".wf-card")).toEqual(Array(7).fill("0"));
    // Each card's delay as its section starts to move in.
    await section.evaluate((element) => {
      const seen = new MutationObserver(() => {
        if (!element.hasAttribute("data-wf-shown")) return;
        seen.disconnect();
        (element as HTMLElement & { delays?: string[] }).delays = [
          ...element.querySelectorAll(".wf-card"),
        ].map((card) => getComputedStyle(card).transitionDelay);
      });
      seen.observe(element, { attributes: true });
    });

    await section.scrollIntoViewIfNeeded();
    await expect(section).toHaveAttribute("data-wf-shown", "");
    expect(
      await section.evaluate((element) => (element as HTMLElement & { delays?: string[] }).delays),
    ).toEqual(["0s", "0.1s", "0.2s", "0.3s", "0.4s", "0.5s", "0.5s"]);
    // Done once the last card is in: every card shows, and a hover keeps its own timing.
    await expect(section).toHaveAttribute("data-wf-done", "");
    expect(await opacities(section, ".wf-card")).toEqual(Array(7).fill("1"));
    expect(
      await section
        .locator(".wf-card")
        .evaluateAll((cards) => cards.map((card) => getComputedStyle(card).transitionDelay)),
    ).toEqual(Array(7).fill("0s"));
  });

  test("brings Pricing's plans in the same way, as they always looked", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));
    const pricing = pageSection(page, "Prices");
    await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
    expect(await opacities(pricing, ".site-pricing-plan")).toEqual(["0", "0", "0"]);
    // Not a card: no card look of the theme's.
    await expect(pricing.locator(".site-pricing-plan.wf-card")).toHaveCount(0);

    await pricing.scrollIntoViewIfNeeded();
    await expect(pricing).toHaveAttribute("data-wf-done", "");
    expect(await opacities(pricing, ".site-pricing-plan")).toEqual(["1", "1", "1"]);
  });

  test("leaves a still section's cards inside a moving Section to move with it (5.44)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));
    await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
    // Below the page, so neither is shown: a Section that moves in, with a section that doesn't
    // inside it, and one that moves in too.
    const waiting = await page.evaluate(() => {
      const outer = document.createElement("section");
      outer.setAttribute("data-wf-entrance", "slideUp");
      outer.innerHTML =
        '<section id="still"><div class="wf-card"></div></section>' +
        '<section id="moves" data-wf-entrance="slideUp"><div class="wf-card"></div></section>';
      document.body.append(outer);
      return ["still", "moves"].map(
        (id) => getComputedStyle(document.querySelector(`#${id} .wf-card`) as Element).opacity,
      );
    });

    expect(waiting).toEqual(["1", "0"]);
  });

  test("hides no card in a section in view as the page opens", async ({ page }) => {
    // Tall enough for every section to be in view at once.
    await page.setViewportSize({ width: 1280, height: 12_000 });
    await page.goto(url("index.html"));
    const section = features(page);

    await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
    await expect(section).toHaveAttribute("data-wf-done", "");
    expect(await opacities(section, ".wf-card")).toEqual(Array(7).fill("1"));
  });

  test("hides no card for a visitor who prefers reduced motion, or in print", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(url("index.html"));
    expect(await opacities(features(page), ".wf-card")).toEqual(Array(7).fill("1"));

    // Printed, with the page marked: on paper, every card shows.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
    await page.emulateMedia({ media: "print" });
    expect(await opacities(features(page), ".wf-card")).toEqual(Array(7).fill("1"));
  });
});

test.describe("staggered cards without the script (5.45)", () => {
  test.use({ motion: true, reducedMotion: "no-preference", javaScriptEnabled: false });

  test("hides no card when the page runs no script", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(url("index.html"));

    await expect(page.locator("html")).not.toHaveAttribute("data-wf-animate");
    expect(
      await pageSection(page, "Same height, 7 cards")
        .locator(".wf-card")
        .evaluateAll((cards) => cards.map((card) => getComputedStyle(card).opacity)),
    ).toEqual(Array(7).fill("1"));
  });
});
