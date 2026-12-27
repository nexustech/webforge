import { featureRows } from "../feature-rows.js";
import { FEATURE_ROWS_SITE } from "./sites/feature-rows.js";
import { expect, openSite, test } from "./test.js";

// Features in rows on an exported site, opened from disk, in each browser (#1635): the images take
// turns on the left and the right, past a feature without one, and on a phone each is above its
// text; whatever the section's space inside, width or frame, nothing overlaps or is cut off.

for (const [width, height] of [
  [320, 640],
  [390, 844],
  [768, 1024],
  [960, 600],
  [1366, 768],
  [1920, 1080],
] as const) {
  test.describe(`${width} × ${height}`, () => {
    test.use({ viewport: { width, height } });

    test("draws each image on its side of its text", async ({ page }) => {
      await openSite(page, FEATURE_ROWS_SITE, "index.html");
      const sections = await featureRows(page);

      expect(Object.keys(sections)).toHaveLength(6);
      for (const [title, { sides, faults }] of Object.entries(sections)) {
        const [first, second] = title === "Browser" ? ["right", "left"] : ["left", "right"];
        const expected =
          width < 768 ? ["above", "none", "above", "above"] : [first, "none", second, first];
        expect.soft(sides, title).toEqual(expected);
        expect.soft(faults, title).toEqual([]);
      }
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(sideways).toBe(false);
    });
  });
}

test("reads each title before its image, whichever side that's on", async ({ page }) => {
  await openSite(page, FEATURE_ROWS_SITE, "index.html");
  const [first] = await page
    .locator("main")
    .evaluate((main) =>
      [...main.querySelectorAll(".site-feature")].map((row) =>
        [...row.querySelectorAll("h1, h2, h3, p, img")].map((each) => each.localName),
      ),
    );
  expect(first?.at(-1)).toBe("img");
  expect(first?.[0]).toMatch(/^h[23]$/);
});
