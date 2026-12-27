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

test("runs nothing one drew, and leaves out one that would break the page", async ({ page }) => {
  await expect(page).not.toHaveTitle("run");
  await expect(page.locator(".wf-own script, .wf-own [onerror]")).toHaveCount(0);
  await expect(page.locator(".wf-own")).toHaveCount(2);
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
