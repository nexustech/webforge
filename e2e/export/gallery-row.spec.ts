import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { boxOf, stripParts, useSpacing } from "./exported-site.js";
import { GALLERY_ROW_SITE } from "./sites/gallery-row.js";
import { expect, openSite, test } from "./test.js";

// A Gallery in *Row* on an exported site, opened from disk, in each browser (#1667): how many of its
// pictures show, and what its buttons, the keys and its links do. The strip's own moves are
// carousel.spec.ts's.

/** Opens the site's page `name` and finds its Gallery's parts. */
async function open(page: Page, name: string, width = 1366, height = 768) {
  await page.setViewportSize({ width, height });
  await openSite(page, GALLERY_ROW_SITE, `${name}.html`);
  const row = page.getByRole("region", { name: "Our work" });
  return { row, ...stripParts(row), controls: row.locator("[data-wf-carousel-controls]") };
}

/** How much of each picture shows in the strip, of its width, to a hundredth. */
const shown = (track: Locator) =>
  track.evaluate((strip) => {
    const view = strip.getBoundingClientRect();
    return [...strip.children].map((each) => {
      const box = each.getBoundingClientRect();
      const part = Math.min(box.right, view.right) - Math.max(box.left, view.left);
      return Math.round((Math.max(0, part) / box.width) * 100) / 100;
    });
  });

/** What {@link shown} gives where `across` pictures and a quarter of the next show, of `count`. */
const opening = (across: number, count: number) =>
  Array.from({ length: count }, (_, at) => (at < across ? 1 : at === across ? 0.25 : 0));

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Each page, how many pictures it has, and how many go across on a phone, a tablet and wider. */
const LAID_OUT = [
  ["index", 6, [2, 3, 4]],
  ["two", 7, [2, 2, 2]],
  ["three", 7, [2, 3, 3]],
  ["five", 7, [2, 3, 5]],
  ["six", 7, [2, 3, 6]],
  ["four", 4, [2, 3, 4]],
  ["pair", 2, [2, 2, 2]],
  ["trio", 3, [2, 3, 4]],
  ["right-to-left", 6, [2, 3, 4]],
] as const;

// A theme's Spacing changes the space between the pictures: Compact, Normal and Roomy.
for (const spacing of ["0.225rem", "0.25rem", "0.275rem"]) {
  test(`shows as many as go across and a quarter of the next (Spacing ${spacing})`, async ({
    page,
  }) => {
    await useSpacing(page, spacing);
    for (const [name, count, across] of LAID_OUT) {
      for (const [width, height, at] of [
        [320, 640, 0],
        [375, 812, 0],
        [960, 600, 1],
        [1366, 768, 2],
        [1920, 1080, 2],
      ] as const) {
        const { track, controls, slides } = await open(page, name, width, height);
        const said = `${name} at ${width} px`;
        const fits = count <= across[at];
        const full = Math.min(count, across[at]);
        const parts = await shown(track);
        opening(full, count).forEach((part, index) => {
          expect
            .soft(Math.abs((parts[index] ?? -1) - part), `${said}: ${parts}`)
            .toBeLessThan(0.03);
        });
        // Where they all fit there's nowhere to go: no button, and no stop for Tab.
        await expect.soft(controls, said).toBeVisible({ visible: !fits });
        expect.soft(await track.getAttribute("tabindex"), said).toBe(fits ? "-1" : "0");
        // Fewer than go across keep their share of the row, as in Grid.
        const [strip, first] = [await boxOf(track), await boxOf(slides.first())];
        expect.soft(first.width, said).toBeLessThan(strip.width / Math.max(2, full));
        expect.soft(await sideways(page), said).toBeLessThanOrEqual(0);
      }
    }
  });
}

test("moves one picture at a time, to the last whole at the row's edge, and round", async ({
  page,
}) => {
  const { track, button, status } = await open(page, "index");

  await button("Next slide").click();
  await expect(status).toHaveText("2 to 5 of 6");
  await expect.poll(async () => (await shown(track)).slice(0, 5)).toEqual([0, 1, 1, 1, 1]);
  await button("Next slide").click();
  await expect(status).toHaveText("3 to 6 of 6");
  // The last page has none after it: a quarter of the one before shows instead.
  await expect.poll(() => shown(track)).toEqual([0, 0.25, 1, 1, 1, 1]);
  await button("Next slide").click();
  await expect(status).toHaveText("1 to 4 of 6");
  await track.focus();
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText("2 to 5 of 6");
});

test("moves the other way where text runs from right to left", async ({ page }) => {
  const { track, button, status } = await open(page, "right-to-left");
  await button("Next slide").click();
  await expect(status).toHaveText("2 to 5 of 6");
  await expect.poll(async () => (await shown(track))[1]).toBe(1);
  await track.focus();
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText("1 to 4 of 6");
});

test("has the part of the next picture loaded as it opens, and each one as it comes in", async ({
  page,
}) => {
  const { slides, button, status } = await open(page, "six");
  const loaded = (index: number) =>
    slides
      .nth(index)
      .locator("img")
      .evaluate(
        (image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
      );
  for (let index = 0; index < 7; index += 1) await expect.poll(() => loaded(index)).toBe(true);
  await button("Next slide").click();
  await expect(status).toHaveText("2 to 7 of 7");
});

test("opens its pictures larger, a link's own aside, wherever the row is", async ({ page }) => {
  const { slides, button, status } = await open(page, "index");
  await expect(slides.nth(2).locator("a")).toHaveAttribute("href", "mailto:shop@example.com");
  await expect(slides.nth(2).locator("[data-wf-lightbox-item]")).toHaveCount(0);

  await button("Next slide").click();
  await expect(status).toHaveText("2 to 5 of 6");
  await slides.nth(3).locator("a").click();
  const viewer = page.locator("dialog[open]");
  await expect(viewer.locator("[data-wf-lightbox-status]")).toHaveText("3 of 5");
  await expect(viewer.locator("[data-wf-lightbox-caption]")).toHaveText("Caption 4");
  // The arrow keys are the open picture's, not the row's.
  await page.keyboard.press("ArrowRight");
  await expect(viewer.locator("[data-wf-lightbox-status]")).toHaveText("4 of 5");
  await page.keyboard.press("Escape");
  await expect(status).toHaveText("2 to 5 of 6");
});

test("brings in the picture the keyboard goes to, whole, with its ring (#1667)", async ({
  page,
}) => {
  const { slides, track } = await open(page, "index");
  await page.keyboard.press("Tab");
  // From the last whole one: Tab itself passes links by in WebKit on macOS.
  await slides.nth(3).locator("a").focus();
  expect((await shown(track))[4]).toBeLessThan(0.5);
  await slides.nth(4).locator("a").focus();
  await expect.poll(async () => (await shown(track))[4]).toBe(1);
  await slides.nth(0).locator("a").focus();
  await expect.poll(async () => (await shown(track))[0]).toBe(1);
});

test("passes axe, with buttons and without", async ({ page }) => {
  for (const name of ["index", "pair"]) {
    await open(page, name);
    expect(
      (await new AxeBuilder({ page }).include(".site-gallery").analyze()).violations,
      name,
    ).toEqual([]);
  }
});

test("shows the buttons and hides them as the window's width changes", async ({ page }) => {
  const { controls, button, track } = await open(page, "four");
  await expect(controls).toBeHidden();
  await page.setViewportSize({ width: 375, height: 768 });
  await expect(controls).toBeVisible();
  await button("Next slide").focus();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(controls).toBeHidden();
  // The focus isn't lost with the button it was on.
  await expect(track).toBeFocused();
});

test("shows a Carousel's buttons in a tab opened later only where its logos don't fit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openSite(page, GALLERY_ROW_SITE, "closed-tab.html");
  await page.getByRole("tab", { name: "Logos" }).click();
  const controlsOf = (name: string) =>
    page.getByRole("region", { name }).locator("[data-wf-carousel-controls]");
  await expect(controlsOf("Logos 5")).toBeVisible();
  await expect(controlsOf("Logos 4")).toBeHidden();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("still scrolls, with a quarter of the next picture to say so", async ({ page }) => {
    const { slides, controls, row } = await open(page, "index");
    await expect(controls).toBeHidden();
    const [first, fifth, frame] = [
      await boxOf(slides.first()),
      await boxOf(slides.nth(4)),
      await boxOf(row),
    ];
    const peek = (frame.x + frame.width - fifth.x) / first.width;
    expect(peek).toBeCloseTo(0.25, 1);
    await slides.last().scrollIntoViewIfNeeded();
    const last = await boxOf(slides.last());
    expect(last.x + last.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
  });
});
