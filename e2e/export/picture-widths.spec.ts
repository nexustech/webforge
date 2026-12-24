import type { Page } from "@playwright/test";
import { PHOTO, PICTURE_WIDTHS_SITE, PLACES } from "./sites/picture-widths.js";
import { expect, openSite, test } from "./test.js";

// Which of a picture's files a browser loads, on an exported page with one large photo in every
// place that shows one differently (#2812, #2811): across the window, the 2560 px file on a screen
// that wide; anywhere else, no wider a file than it needs; and nowhere one too small for its place.

/** A picture as the page drew it. */
type Shown = {
  readonly alt: string;
  /** The file's width the browser chose, from its name. */
  readonly loaded: number;
  /** How wide the whole photo shows, in the screen's own pixels: past its box where it's cut. */
  readonly needed: number;
  /** The widths the page offers, smallest first. */
  readonly offered: readonly number[];
};

/** Every picture of the page, once each has chosen its file. */
async function picturesShown(page: Page): Promise<Shown[]> {
  await openSite(page, PICTURE_WIDTHS_SITE, "index.html");
  return page.locator("main img").evaluateAll(
    (images, ratio) =>
      Promise.all(
        images.map(async (image) => {
          if (!(image instanceof HTMLImageElement)) throw new Error("Not an image");
          // The lightbox's own holds nothing until a picture opens.
          if (image.closest("dialog") !== null) return undefined;
          image.loading = "eager";
          await image.decode();
          const box = { width: image.clientWidth, height: image.clientHeight };
          const covers = getComputedStyle(image).objectFit === "cover";
          const shown = covers ? Math.max(box.width, box.height * ratio) : box.width;
          return {
            alt: image.alt,
            loaded: Number(/-(\d+)\.\w+\?\d+$/.exec(image.currentSrc)?.[1]),
            needed: shown * devicePixelRatio,
            offered: [...image.srcset.matchAll(/ (\d+)w/g)].map(([, width]) => Number(width)),
          };
        }),
      ).then((all) => all.filter((each) => each !== undefined)),
    PHOTO.width / PHOTO.height,
  );
}

/** The picture named `alt` among `shown`. */
function pictureAt(shown: readonly Shown[], alt: string): Shown {
  const found = shown.find((picture) => picture.alt === alt);
  if (found === undefined) throw new Error(`No picture named "${alt}"`);
  return found;
}

/**
 * Whether `picture` loaded a file with enough pixels for its place, or the widest there is. On a
 * screen of more than one pixel to the CSS pixel, Chromium may settle for the file below when the
 * one it needs is nearer to that than to the next: its own rule, the two widths' geometric mean.
 */
function isEnough({ loaded, needed, offered }: Shown, density: number): boolean {
  const next = offered.find((width) => width > loaded);
  if (next === undefined || loaded >= needed - 1) return true;
  return density > 1 && needed <= Math.sqrt(loaded * next) + 1;
}

for (const { width, height, density, widest } of [
  { width: 2560, height: 1440, density: 1, widest: 2560 },
  { width: 1920, height: 1080, density: 1, widest: 1920 },
  { width: 1536, height: 864, density: 1.25, widest: 1920 },
]) {
  test.describe(`${width} × ${height} at ${density * 100}%`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: density });

    test(`loads the ${widest} px file across the window, and no more than it needs elsewhere`, async ({
      page,
    }) => {
      const shown = await picturesShown(page);
      for (const place of PLACES) {
        const picture = pictureAt(shown, place.name);
        const said = `"${place.name}", ${Math.round(picture.needed)} px wide, of ${picture.offered}`;
        expect.soft(picture.offered.at(-1), said).toBe(place.wide ? 2560 : 1920);
        // The smallest file with enough pixels: across the window, one as wide as the screen, or
        // the widest where a shape cuts more of the photo off than the window shows.
        const smallest = picture.offered.find((each) => each >= picture.needed - 1);
        const enough = smallest ?? picture.offered.at(-1);
        if (place.wide && place.cut !== true) expect.soft(enough, said).toBe(widest);
        expect.soft(isEnough(picture, density), `${said}: loaded ${picture.loaded}`).toBe(true);
        expect.soft(picture.loaded, said).toBeLessThanOrEqual(enough ?? 0);
      }
    });
  });
}

for (const { name, width, height, density } of [
  { name: "a tablet", width: 820, height: 1180, density: 1 },
  { name: "a phone", width: 390, height: 844, density: 1 },
  { name: "a phone with a sharp screen", width: 390, height: 844, density: 3 },
  { name: "a laptop with a sharp screen", width: 1440, height: 900, density: 2 },
]) {
  test.describe(name, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: density });

    test("loads no picture smaller than it shows", async ({ page }) => {
      const shown = await picturesShown(page);
      for (const { name, behind } of PLACES) {
        // A picture behind a section asks for the window's width, and a section taller than the
        // picture's shape, as on a phone, shows it wider: as it was before.
        if (behind === true) continue;
        const picture = pictureAt(shown, name);
        expect.soft(isEnough(picture, density), `"${name}": ${JSON.stringify(picture)}`).toBe(true);
      }
    });
  });
}

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  // It was drawn as wide as its `sizes` said: half the window, whatever its Carousel's width.
  test(`a Carousel's image fills it at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openSite(page, PICTURE_WIDTHS_SITE, "index.html");
    const strips = page.locator('[data-layout="images"] [data-wf-carousel-track]');
    const widths = await strips.evaluateAll((all) =>
      all.map((strip) => [strip.clientWidth, strip.querySelector("img")?.clientWidth]),
    );
    expect(widths).toHaveLength(3);
    for (const [strip, image] of widths) expect.soft(image).toBe(strip);
  });
}
