import { readFile } from "node:fs/promises";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { boxOf } from "./exported-site.js";
import { GALLERY_ROW_SITE } from "./sites/gallery-row.js";
import {
  MOVING_STRIP_ARABIC_SITE,
  MOVING_STRIP_SITE,
  PHRASES,
  SCRIPT_MISSING,
} from "./sites/moving-strip.js";
import type { SiteFolder } from "./sites/site.js";
import { expect, openSite, test } from "./test.js";

// Strips that run by themselves, opened from disk, in each browser (#2093, #1573): a Logos section's
// Strip and Scrolling text. The script's own rules are strip.test.ts's.

const LOGOS = ".site-logos";
const TEXT = ".site-scrolling-text";

/** The parts of the strip in `section`, the page's `nth` of its kind. */
function stripIn(page: Page, section: string, nth = 0) {
  const root = page.locator(`${section} [data-wf-strip]`).nth(nth);
  const view = root.locator("[data-wf-strip-window]");
  const track = view.locator("> *");
  return {
    root,
    view,
    track,
    set: track.locator("> *").first(),
    copies: root.locator("[data-wf-strip-copies]"),
    button: root.getByRole("button"),
  };
}
type Strip = ReturnType<typeof stripIn>;

async function open(
  page: Page,
  file: string,
  { width = 1366, height = 768, site = MOVING_STRIP_SITE as SiteFolder } = {},
) {
  await page.setViewportSize({ width, height });
  await openSite(page, site, file);
  return { logos: stripIn(page, LOGOS), text: stripIn(page, TEXT) };
}

/** How far to the side the strip is moved, in px. */
const at = (strip: Strip) =>
  strip.track.evaluate((track) => new DOMMatrix(getComputedStyle(track).transform).m41);

/** How far it goes in 400 ms: less than 0 to the left. */
const moved = (strip: Strip) =>
  strip.track.evaluate(async (track) => {
    const now = () => new DOMMatrix(getComputedStyle(track).transform).m41;
    const from = now();
    await new Promise((done) => setTimeout(done, 400));
    return now() - from;
  });

/** Waits until it runs: to the left with `way` -1, to the right with 1. */
const runs = (strip: Strip, way: 1 | -1) =>
  expect.poll(async () => Math.sign(Math.round(await moved(strip)))).toBe(way);

const standsStill = async (strip: Strip) => {
  await expect.poll(() => moved(strip)).toBe(0);
  expect(await moved(strip)).toBe(0);
};

/** Puts the strip `part` of the way through its round. */
const put = (strip: Strip, part: number) =>
  strip.track.evaluate((track, part) => {
    const [move] = track.getAnimations();
    const length = Number(move?.effect?.getComputedTiming().duration);
    if (move === undefined || !(length > 0)) throw new Error("It doesn't run");
    move.currentTime = part * length;
  }, part);

/** Whether everything the strip holds, once, is inside its window, and none of it is cut. */
const allShows = (strip: Strip) =>
  strip.view.evaluate((view) => {
    const edges = view.getBoundingClientRect();
    return [...(view.firstElementChild?.firstElementChild?.children ?? [])].every((each) => {
      const box = each.getBoundingClientRect();
      return box.width > 0 && box.left >= edges.left - 1 && box.right <= edges.right + 1;
    });
  });

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Whether `inner` with its ring is between the strip's ends. */
async function wholeIn(view: Locator, inner: Locator) {
  const [edges, box] = [await boxOf(view), await boxOf(inner)];
  return box.x - 6 >= edges.x && box.x + box.width + 6 <= edges.x + edges.width;
}

test.describe("moving", () => {
  test.use({ motion: true, reducedMotion: "no-preference" });

  test("runs to the left, with no gap, no jump where it joins and no sideways scroll", async ({
    page,
  }) => {
    for (const width of [375, 960, 1366, 3840]) {
      const strips = await open(page, "index.html", { width });
      for (const [name, strip] of Object.entries(strips)) {
        const said = `${name} at ${width} px`;
        await strip.root.scrollIntoViewIfNeeded();
        await runs(strip, -1);
        // The first of the copies is where the first of the set was, one round on.
        const [first, copy] = [
          await strip.set.evaluate((set) => set.getBoundingClientRect().x),
          await strip.copies.evaluate((set) => set.getBoundingClientRect().x),
        ];
        const round = await strip.track.evaluate((track) => {
          const effect = track.getAnimations()[0]?.effect;
          const frames = effect instanceof KeyframeEffect ? effect.getKeyframes() : [];
          return Math.abs(new DOMMatrix(String(frames[1]?.transform)).m41);
        });
        const set = await strip.set.evaluate((each) => each.getBoundingClientRect().width);
        expect.soft(Math.abs(round - set), said).toBeLessThan(0.05);
        expect.soft(copy, said).toBeGreaterThan(first);
        // At the end of its round the copies reach the far edge.
        await put(strip, 0.9999);
        const [edge, end] = [
          await strip.view.evaluate((view) => view.getBoundingClientRect().right),
          await strip.copies.evaluate((each) => each.getBoundingClientRect().right),
        ];
        expect.soft(end, said).toBeGreaterThanOrEqual(edge - 1);
        expect.soft(await sideways(page), said).toBeLessThanOrEqual(0);
      }
    }
  });

  test("takes its height from the first, so nothing moves down as the script starts", async ({
    page,
  }) => {
    const { logos, text } = await open(page, SCRIPT_MISSING, { width: 960, height: 600 });
    const before = [await boxOf(logos.root), await boxOf(text.root)];
    await open(page, "index.html", { width: 960, height: 600 });
    await expect(logos.button).toBeVisible();
    expect([await boxOf(logos.root), await boxOf(text.root)]).toEqual(before);
  });

  test("stops and starts from its button, by the keyboard", async ({ page }) => {
    const { text } = await open(page, "index.html");
    await runs(text, -1);
    await expect(text.button).toHaveAccessibleName("Stop the movement");
    await text.button.focus();
    await page.keyboard.press("Enter");
    await expect(text.button).toHaveAccessibleName("Start the movement");
    await standsStill(text);
    await page.keyboard.press("Space");
    await expect(text.button).toHaveAccessibleName("Stop the movement");
    await runs(text, -1);
  });

  test("waits while the mouse is over it, and stays stopped if its button stopped it", async ({
    page,
  }) => {
    const { logos } = await open(page, "index.html");
    await runs(logos, -1);
    await logos.view.hover();
    await standsStill(logos);
    await page.mouse.move(2, 2);
    await runs(logos, -1);
    await logos.button.click();
    await logos.view.hover();
    await page.mouse.move(2, 2);
    await standsStill(logos);
  });

  for (const file of ["index.html", "backwards.html"]) {
    test(`shows the logo the keyboard is on whole, wherever the strip is, in ${file}`, async ({
      page,
    }) => {
      const { logos } = await open(page, file, { width: 375, height: 812 });
      const links = logos.set.locator("a");
      await expect(links).toHaveCount(6);
      for (const part of [0, 0.3, 0.6, 0.95]) {
        await logos.button.focus();
        await put(logos, part);
        for (let index = 0; index < 6; index += 1) {
          // By the keyboard, so the focus shows; focus() keeps it so in every browser, where
          // Safari's Tab passes links by.
          await page.keyboard.press("Shift");
          await links.nth(index).focus();
          await expect
            .poll(() => wholeIn(logos.view, links.nth(index)), `logo ${index + 1} at ${part}`)
            .toBe(true);
        }
        await standsStill(logos);
      }
      await logos.button.focus();
      await runs(logos, file === "index.html" ? -1 : 1);
    });
  }

  test("reads each logo and phrase once, and a copy's link still works", async ({ page }) => {
    const { logos, text } = await open(page, "index.html");
    await runs(logos, -1);
    await expect(page.getByRole("link", { name: "Logo 1" })).toHaveCount(1);
    await expect(text.root.getByRole("listitem")).toHaveCount(PHRASES.length);
    const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((e) => e.id));
    expect(new Set(ids).size).toBe(ids.length);
    const copied = logos.copies.locator("a").first();
    await expect(copied).toHaveAttribute("tabindex", "-1");
    await put(logos, 0.95);
    await logos.view.hover();
    await page.evaluate(() => {
      document.addEventListener("click", (event) => {
        event.preventDefault();
        const link = (event.target as Element).closest("a");
        document.title = `clicked ${link?.getAttribute("href")}`;
      });
    });
    await copied.click();
    await expect(page).toHaveTitle("clicked https://example.com/1");
    expect(
      (await new AxeBuilder({ page }).include(LOGOS).include(TEXT).analyze()).violations,
    ).toEqual([]);
  });

  test("goes backwards, and at the speed chosen", async ({ page }) => {
    const { logos, text } = await open(page, "backwards.html");
    await runs(logos, 1);
    await runs(text, 1);
    const speeds = await page.evaluate(() =>
      [...document.querySelectorAll("[data-wf-strip-window] > *")].map((track) => {
        const [move] = track.getAnimations();
        const { duration } = move?.effect?.getComputedTiming() ?? {};
        const wide = track.firstElementChild?.getBoundingClientRect().width ?? 0;
        return Math.round((wide / Number(duration)) * 1000);
      }),
    );
    expect(speeds).toEqual([40, 80]);
  });

  test("runs one phrase over and over, and leaves one logo standing", async ({ page }) => {
    // Wide enough that forty copies don't cover it at the usual space, so they stand further apart.
    const { logos, text } = await open(page, "one.html", { width: 7680 });
    await runs(text, -1);
    await expect(text.copies.locator("> *")).toHaveCount(40);
    await put(text, 0.9999);
    const [edge, end] = [await boxOf(text.view), await boxOf(text.copies)];
    expect(end.x + end.width).toBeGreaterThanOrEqual(edge.x + edge.width - 1);
    await expect(logos.button).toBeHidden();
    await expect(logos.copies).toHaveCount(0);
    expect(await allShows(logos)).toBe(true);
  });

  test("goes the way its words are read", async ({ page }) => {
    await open(page, "arabic.html");
    await runs(stripIn(page, TEXT, 0), 1);
    await runs(stripIn(page, TEXT, 1), -1);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });

  test("goes the way the site's language is read, for logos", async ({ page }) => {
    await open(page, "index.html", { site: MOVING_STRIP_ARABIC_SITE });
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    const [forwards, backwards] = [stripIn(page, LOGOS, 0), stripIn(page, LOGOS, 1)];
    await runs(forwards, 1);
    await backwards.root.scrollIntoViewIfNeeded();
    await runs(backwards, -1);
    // The logos keep the order they have in Row.
    const names = await forwards.set
      .locator("img")
      .evaluateAll((all) =>
        all
          .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
          .map((each) => each.getAttribute("alt")),
      );
    expect(names).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Logo ${n}`));
  });

  test("waits out of view, with its pictures loaded before it's in it", async ({ page }) => {
    const { logos } = await open(page, "below.html", { width: 375, height: 600 });
    await expect(logos.root).toHaveAttribute("data-ready", "");
    await standsStill(logos);
    await logos.root.scrollIntoViewIfNeeded();
    await runs(logos, -1);
    await expect
      .poll(() =>
        logos.track
          .locator("img")
          .evaluateAll((all) =>
            all.every(
              (each) =>
                (each as HTMLImageElement).complete && (each as HTMLImageElement).naturalWidth > 0,
            ),
          ),
      )
      .toBe(true);
    await page.evaluate(() => scrollTo(0, 0));
    await standsStill(logos);
  });

  test("is measured again for another width, and goes on from where it was", async ({ page }) => {
    const { text } = await open(page, "index.html", { width: 375, height: 812 });
    await runs(text, -1);
    await text.button.click();
    await put(text, 0.5);
    const before = await at(text);
    const few = await text.copies.locator("> *").count();
    await page.setViewportSize({ width: 3840, height: 812 });
    await expect.poll(() => text.copies.locator("> *").count()).toBeGreaterThan(few);
    expect(Math.abs((await at(text)) - before)).toBeLessThan(2);
    await standsStill(text);
  });

  test("stops for good when less motion is asked for during the visit", async ({ page }) => {
    const { logos, text } = await open(page, "index.html", { width: 375, height: 812 });
    await runs(logos, -1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const strip of [logos, text]) {
      await expect(strip.copies).toHaveCount(0);
      await expect(strip.button).toBeHidden();
      expect(await at(strip)).toBe(0);
      expect(await allShows(strip)).toBe(true);
    }
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await runs(logos, -1);
  });

  test("prints everything once, still, wherever it was", async ({ page }) => {
    const { logos, text } = await open(page, "index.html", { width: 700, height: 900 });
    await runs(logos, -1);
    await put(logos, 0.5);
    await put(text, 0.5);
    await page.emulateMedia({ media: "print" });
    for (const strip of [logos, text]) {
      await expect(strip.copies).toBeHidden();
      await expect(strip.button).toBeHidden();
      expect(await allShows(strip)).toBe(true);
    }
  });

  test("is a line that scrolls when its script can't be found", async ({ page }) => {
    const { logos } = await open(page, SCRIPT_MISSING, { width: 375, height: 812 });
    await expect(logos.button).toBeHidden();
    const [wide, line] = await logos.view.evaluate((view) => {
      view.scrollLeft = 10_000;
      return [view.scrollLeft, view.getBoundingClientRect().height];
    });
    expect(wide).toBeGreaterThan(0);
    expect(line).toBeLessThan(80);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
});

/** Everything in view, with no button and no copies, whatever the width. */
async function checkStill(page: Page) {
  for (const width of [375, 1366]) {
    for (const file of ["index.html", "long.html", "one.html"]) {
      const strips = await open(page, file, { width });
      for (const strip of Object.values(strips)) {
        if ((await strip.root.count()) === 0) continue;
        await expect(strip.button).toBeHidden();
        await expect(strip.copies).toHaveCount(0);
        expect(await allShows(strip), `${file} at ${width} px`).toBe(true);
      }
      expect(await sideways(page), `${file} at ${width} px`).toBeLessThanOrEqual(0);
    }
  }
}

test("stands still with everything in view for a visitor who prefers less motion", async ({
  page,
}) => {
  await checkStill(page);
  const { text } = await open(page, "index.html");
  // The symbols stand between the phrases, with none after the last.
  await expect(text.root.locator("[data-wf-strip-symbol]:visible")).toHaveCount(PHRASES.length - 1);
  expect(
    (await new AxeBuilder({ page }).include(LOGOS).include(TEXT).analyze()).violations,
  ).toEqual([]);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false, motion: true, reducedMotion: "no-preference" });

  test("stands still with everything in view", async ({ page }) => {
    await checkStill(page);
  });
});

test("only a site with a strip has its script and styles", async () => {
  const has = async (site: SiteFolder) => {
    const html = await readFile(join(site.dir, "index.html"), "utf8");
    const files = [...html.matchAll(/(?:href|src)="([^":]+\.(?:css|js))"/g)].map(
      ([, file]) => file,
    );
    const texts = await Promise.all(
      files.map((file) => readFile(join(site.dir, String(file)), "utf8")),
    );
    return texts.join("\n").includes("data-wf-strip");
  };
  expect(await has(MOVING_STRIP_SITE)).toBe(true);
  expect(await has(GALLERY_ROW_SITE)).toBe(false);
});
