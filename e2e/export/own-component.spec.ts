import type { Page } from "@playwright/test";
import { OWN_COMPONENT_SITE } from "./sites/own-component.js";
import { expect, openSite, test } from "./test.js";

// What components of the site's own drew, on an exported page opened from disk with the network
// blocked (C5, #2163): with each element's picture, text and link, inside its own place, and with
// nothing left that runs or loads.

const card = (page: Page, title: string) =>
  page.locator(".wf-own").filter({ has: page.getByRole("heading", { name: title }) });

test.beforeEach(({ page }) => openSite(page, OWN_COMPONENT_SITE, "index.html"));

test("shows each with its own picture, text and link", async ({ page }) => {
  for (const [title, alt, text] of [
    ["First", "Rosa at the counter", "Open today"],
    ["Second", "The shop", "Closed on Monday"],
  ] as const) {
    const picture = card(page, title).getByRole("img", { name: alt });
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
    await expect(picture).toHaveCSS("object-fit", "cover");
    await expect(card(page, title).getByText(text)).toBeVisible();
  }
  await card(page, "First").getByRole("link", { name: "Read more" }).click();
  await expect(page).toHaveURL(/about\.html$/);
});

for (const [device, viewport] of [
  ["a computer", { width: 1280, height: 800 }],
  ["a phone", { width: 375, height: 700 }],
] as const) {
  test.describe(`a list's items on ${device} (#2942)`, () => {
    test.use({ viewport });

    test("show each its own picture, text and link", async ({ page }) => {
      const items = page.locator(".wf-own li");
      await expect(items).toHaveCount(2);
      const files: string[] = [];
      for (const [name, alt, text] of [
        ["Rosa", "Rosa kneading", "Up at four"],
        ["Tom", "Tom icing", "Makes the cakes"],
      ] as const) {
        const item = items.filter({ has: page.getByRole("heading", { name }) });
        const picture = item.getByRole("img", { name: alt });
        await picture.scrollIntoViewIfNeeded();
        await expect
          .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
          .toBeGreaterThan(0);
        // From the site's own folder, as WebP where the browser takes it.
        const file = await picture.evaluate((image: HTMLImageElement) => image.currentSrc);
        expect(file).toMatch(/^file:.*\.webp$/);
        files.push(file);
        await expect(item.getByText(text)).toBeVisible();
      }
      expect(new Set(files).size).toBe(2);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);

      const link = items.first().getByRole("link", { name: "About Rosa" });
      await expect(link).toHaveAttribute("href", "about.html");
      await link.click();
      await expect(page).toHaveURL(/about\.html$/);
    });
  });
}

test("runs nothing one drew, and leaves out one that would break the page", async ({ page }) => {
  await expect(page).not.toHaveTitle("run");
  await expect(page.locator(".wf-own script, .wf-own [onerror]")).toHaveCount(0);
  await expect(page.locator(".wf-own")).toHaveCount(3);
  await expect(page.getByText("Broken")).toHaveCount(0);
});

test("keeps each inside its place, with ids of its own", async ({ page }) => {
  const ids = await page
    .locator(".wf-own [id]")
    .evaluateAll((elements) => elements.map((element) => element.id));
  expect(ids.length).toBeGreaterThan(2);
  expect(new Set(ids).size).toBe(ids.length);

  // What reaches out of its place is cut there, so the page never scrolls sideways.
  const [scrolls, window] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(scrolls).toBeLessThanOrEqual(window);
  await expect(card(page, "First")).toHaveCSS("overflow-x", "clip");
});

test.describe("on a short page of a theme that colours every second section", () => {
  test.use({ viewport: { width: 1280, height: 1600 } });
  test.beforeEach(({ page }) => openSite(page, OWN_COMPONENT_SITE, "short/index.html"));

  test("counts as a section, and the last one is on the Footer", async ({ page }) => {
    const sections = page.locator("#main > section");
    await expect(sections).toHaveCount(4);
    const [story, banner, place, order] = await sections.evaluateAll((all) =>
      all.map((each) => getComputedStyle(each).backgroundColor),
    );
    expect(banner).not.toBe(story);
    expect([place, order]).toEqual([story, banner]);

    const [last, footer, above] = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
      return [
        box("#main > section:last-child")?.bottom,
        box("footer.site-footer")?.top,
        [box("#main > section:nth-child(3)")?.bottom, box("#main > section:last-child")?.top],
      ] as const;
    });
    expect(last).toBeCloseTo(footer ?? 0, 0);
    expect((above[1] ?? 0) - (above[0] ?? 0)).toBeGreaterThan(20);
  });

  test("has the page's one main heading, and no button that goes nowhere", async ({ page }) => {
    await expect(page.locator("h1")).toHaveText(["Banner"]);
    await expect(page.getByText("Order now")).toHaveCount(0);
    await expect(page.getByText("Our menu")).toHaveCSS("text-decoration-line", "none");
  });
});
