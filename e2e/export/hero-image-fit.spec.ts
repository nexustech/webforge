import type { Page } from "@playwright/test";
import { HERO_IMAGE_FIT_SITE, type HeroFit } from "./sites/hero-image-fit.js";
import { expect, openSite, test, untilStill } from "./test.js";

// How a Hero's image fits (#1587, #1588) on an exported site, opened from disk: filling its half of
// the section to the window's edge, above the text on a phone, below a Header joined to it; and
// inset, a card with the page's colour round it, inside the window at Whole screen.

/** Where the Header, the Hero, its image and its text are, once the page has them. */
const placed = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => {
      const found = document.querySelector(selector)?.getBoundingClientRect();
      if (found === undefined) throw new Error(`No ${selector}`);
      return { left: found.left, top: found.top, right: found.right, bottom: found.bottom };
    };
    return {
      header: box("header.site-header"),
      section: box(".site-hero"),
      image: box(".site-hero img"),
      title: box(".site-hero h1"),
      text: box(".site-hero h1 + *"),
      titleCut: (() => {
        const title = document.querySelector(".site-hero h1");
        return title === null || title.scrollWidth > title.clientWidth;
      })(),
      after: box(".site-text-section h2"),
      width: document.documentElement.clientWidth,
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

/** Opens `folder`'s page, once the script has measured its Header and the Hero has its height. */
async function open(page: Page, folder: HeroFit) {
  await openSite(page, HERO_IMAGE_FIT_SITE, `${folder}/index.html`);
  await untilStill(async () => (await placed(page)).section.bottom);
  return placed(page);
}

for (const [width, height] of [
  [768, 1024],
  [960, 600],
  [1366, 768],
  [1920, 1080],
] as const) {
  test.describe(`${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test("fills the half of the section beside the text, to its edges", async ({ page }) => {
      for (const folder of ["half", "half-screen"] as const) {
        const at = await open(page, folder);
        expect(at.image.left, folder).toBeCloseTo(at.width / 2, 0);
        expect(at.image.right, folder).toBeCloseTo(at.width, 0);
        expect(at.image.top, folder).toBeCloseTo(at.section.top, 0);
        expect(at.image.bottom, folder).toBeCloseTo(at.section.bottom, 0);
        // The text keeps to its own half, starting where the next section's does.
        expect(at.title.right, folder).toBeLessThan(at.image.left);
        expect(at.titleCut, folder).toBe(false);
        expect(at.title.left, folder).toBeCloseTo(at.after.left, 0);
        expect(at.sideways, folder).toBe(false);
      }
    });

    test("keeps the text clear of its half with any Space inside", async ({ page }) => {
      for (const folder of [
        "half-left-xl",
        "half-left-200",
        "half-left-computer",
        "half-right-200",
      ] as const) {
        const at = await open(page, folder);
        expect(at.image.left, folder).toBeCloseTo(at.width / 2, 0);
        // The text's own box, whose lines can be full, and the gap an even padding leaves it.
        expect(at.text.right, folder).toBeLessThanOrEqual(at.image.left - 39);
        expect(at.titleCut, folder).toBe(false);
        expect(at.sideways, folder).toBe(false);
      }
    });

    test("takes half of an even Space inside from the text's width, as other sections do", async ({
      page,
    }) => {
      // The column's half, less the 40 px to the image; at 768 px, 280, 248 and 216.
      for (const [folder, space] of [
        ["half-even-m", 64],
        ["half-even-l", 96],
        ["half-even-xl", 128],
      ] as const) {
        const at = await open(page, folder);
        // A new Hero's content is at most Wide, 1152 px.
        const column = Math.min(at.width - 2 * space, 1152);
        expect(at.text.right - at.text.left, folder).toBeCloseTo(column / 2 - 40, 0);
        expect(at.text.right, folder).toBeCloseTo(at.image.left - 40, 0);
        expect(at.titleCut, folder).toBe(false);
        expect(at.sideways, folder).toBe(false);
      }
    });

    test("starts below a Header joined to the Hero, down to its foot", async ({ page }) => {
      const at = await open(page, "half-joined");
      expect(at.section.top).toBeCloseTo(at.header.top, 0);
      expect(at.image.top).toBeCloseTo(at.header.bottom, 0);
      expect(at.image.bottom).toBeCloseTo(at.section.bottom, 0);
      expect(at.title.top).toBeGreaterThan(at.header.bottom);
    });

    test("insets the image inside the window, with the page all round it", async ({ page }) => {
      const margin = width >= 1024 ? 24 : 16;
      const at = await open(page, "inset-screen");
      expect(at.section.bottom).toBeCloseTo(height, 0);
      expect(at.section.top).toBeCloseTo(at.header.bottom, 0);
      expect(at.image.left).toBeCloseTo(margin, 0);
      expect(at.image.right).toBeCloseTo(at.width - margin, 0);
      expect(at.image.top).toBeCloseTo(at.section.top + margin, 0);
      expect(at.image.bottom).toBeCloseTo(at.section.bottom - margin, 0);
      expect(at.sideways).toBe(false);
      // Joined, on a Reversed section's colour: below the Header, and still inside the window.
      const joined = await open(page, "inset-reversed");
      expect(joined.section.top).toBeCloseTo(joined.header.top, 0);
      expect(joined.section.bottom).toBeCloseTo(height, 0);
      expect(joined.image.top).toBeCloseTo(joined.header.bottom + margin, 0);
    });
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("shows the image above the text at 4:3, and an inset one in its margin", async ({
    page,
  }) => {
    const at = await open(page, "half");
    expect(at.image.left).toBeCloseTo(0, 0);
    expect(at.image.right).toBeCloseTo(375, 0);
    expect(at.image.bottom - at.image.top).toBeCloseTo((375 * 3) / 4, 0);
    expect(at.title.top).toBeGreaterThan(at.image.bottom);
    expect(at.titleCut).toBe(false);
    expect(at.sideways).toBe(false);

    const joined = await open(page, "half-joined");
    expect(joined.image.top).toBeCloseTo(joined.header.bottom, 0);

    const inset = await open(page, "inset-screen");
    expect(inset.image.left).toBeCloseTo(16, 0);
    expect(inset.image.right).toBeCloseTo(359, 0);
    // The card cuts what's past it, so the text has to stay inside.
    expect(inset.title.right).toBeLessThanOrEqual(inset.image.right);
    expect(inset.titleCut).toBe(false);
    expect(inset.sideways).toBe(false);
  });
});
