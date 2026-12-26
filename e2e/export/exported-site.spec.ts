import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { priceList } from "@webforge/test-utils";
import { ended } from "./exported-site.js";
import { FIXTURE_SITE } from "./sites/fixture.js";
import { expect, openSite, test } from "./test.js";

// The exported fixture site, opened from disk (file://) in Chromium, Firefox and WebKit with the
// network blocked (X1, C8; `outsideRequests`, export/test.ts): it must look and work right without
// any server or external request.

/** The Header's navigation (the Footer's is another). */
const mainNavigation = (page: Page) => page.getByRole("navigation", { name: "Main navigation" });

/**
 * The menu on small screens and the dropdowns in it (2.6): each a <details>, whose <summary> opens
 * it and which is open or not. `name` is the summary's text.
 */
const disclosure = (page: Page, selector: string, name: string) => {
  const details = page
    .locator(selector)
    .filter({ has: page.locator("summary", { hasText: name }) });
  return { details, summary: details.locator(":scope > summary") };
};

/** The fixture's Carousel of customers' quotes (2.10), its strip and its buttons. */
const quotes = (page: Page) => {
  const carousel = page.getByRole("region", { name: "What customers say" });
  return {
    carousel,
    track: carousel.locator("[data-wf-carousel-track]"),
    button: (name: string) => carousel.getByRole("button", { name }),
    scrollLeft: () =>
      carousel.locator("[data-wf-carousel-track]").evaluate((track) => track.scrollLeft),
    /** How far the strip must scroll to show slide `index`. */
    slideAt: (index: number) =>
      carousel
        .locator("[data-wf-carousel-track]")
        .evaluate(
          (track, at) =>
            ((track.children[at] as HTMLElement | undefined)?.offsetLeft ?? 0) -
            ((track.children[0] as HTMLElement | undefined)?.offsetLeft ?? 0),
          index,
        ),
  };
};

/**
 * Scrolls the page down `by` pixels, with the mouse wheel or by script, and waits for the scroll to
 * end: macOS animates the wheel's, and a jump made before it ends is overtaken by the rest of it
 * (#347). It has ended once the page has moved and two reads in a row agree. Reads the page's
 * layout, not its scripts, so it works without JavaScript too. A test that ends soon after its
 * scroll scrolls by script: WebKit's browser on macOS can crash as a page closes soon after a
 * wheel's scroll (#2667).
 */
async function scrollDown(
  page: Page,
  by: number,
  input: "wheel" | "script" = "wheel",
): Promise<void> {
  const main = page.getByRole("main");
  const top = async () => (await main.boundingBox())?.y ?? 0;
  const start = await top();
  if (input === "wheel") await page.mouse.wheel(0, by);
  else await page.evaluate((y) => window.scrollBy(0, y), by);
  let last = Number.NaN;
  await expect
    .poll(async () => {
      const now = await top();
      const ended = now < start && now === last;
      last = now;
      return ended;
    })
    .toBe(true);
}

async function open(page: Page, name: string, anchor = ""): Promise<void> {
  await openSite(page, FIXTURE_SITE, name, anchor);
  await page.waitForLoadState("load");
}

test.describe("exported site from disk", () => {
  test("draws a section's background image from the export folder, behind its text (2.26)", async ({
    page,
  }) => {
    await open(page, "about.html");

    const section = page.locator("section.site-text-section");
    await expect(section).toHaveClass(/\bisolate\b/);
    // Decorative: the section's text says what it's about.
    const image = section.locator("picture > img");
    await expect(image).toHaveAttribute("alt", "");
    await image.scrollIntoViewIfNeeded();
    await expect(image).toHaveJSProperty("complete", true);
    expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    expect(await image.evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(
      /^file:.*\/assets\/img\/hero-\d+\.(webp|jpg)$/,
    );
    // Behind the text: the heading is what a click there reaches.
    await expect(section.getByRole("heading", { name: "Our story" })).toBeVisible();
    expect(
      await section.evaluate((frame) => {
        // Its title, the page's `h1` where it has no main heading of its own (#1173).
        const title = frame.querySelector(":is(h1, h2)");
        const box = title?.getBoundingClientRect();
        if (box === undefined) return null;
        return document.elementFromPoint(box.x + 4, box.y + box.height / 2) === title;
      }),
    ).toBe(true);
  });

  test("cuts an Image to its shape around the focal point, from a file wide enough to cover it (3.19)", async ({
    page,
  }) => {
    await open(page, "about.html");

    // The photo is 1600 × 1000: in a 448 px wide Portrait frame it shows 956 px wide, and at a
    // 480 px set height 768 px wide, so each asks for the 1280 px file, not the 640 px one.
    for (const [name, ratio] of [
      ["Hills in a portrait frame", 3 / 4],
      ["Hills at a set height", 320 / 480],
    ] as const) {
      const image = page.getByRole("img", { name });
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveJSProperty("complete", true);
      const shown = await image.evaluate((img: HTMLImageElement) => ({
        width: img.getBoundingClientRect().width,
        height: img.getBoundingClientRect().height,
        fit: getComputedStyle(img).objectFit,
        file: img.naturalWidth,
      }));
      expect(shown.width / shown.height, name).toBeCloseTo(ratio, 2);
      expect(shown.fit, name).toBe("cover");
      expect(shown.file, name).toBeGreaterThanOrEqual(shown.height * 1.6);
    }
    // Side by side, the two line up at the top.
    const tops = await page
      .locator("#shapes img")
      // Not the closed lightbox's.
      .filter({ visible: true })
      .evaluateAll((images) => images.map((img) => Math.round(img.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
  });

  test("links to the price list, copied byte for byte, in a new tab (1.28)", async ({ page }) => {
    await open(page, "about.html");

    const link = page.getByRole("link", { name: "Price list (PDF)" });
    await expect(link).toHaveAttribute("target", "_blank");
    // The browser resolves the link from the page on disk to the exported file.
    const url = await link.evaluate((anchor: HTMLAnchorElement) => anchor.href);
    expect(url).toMatch(/^file:.*\/files\/price-list\.pdf$/);
    expect([...readFileSync(fileURLToPath(url))]).toEqual([...priceList()]);
  });

  test("links its favicon set, which loads from the export folder, and writes its share picture (3.4)", async ({
    page,
  }) => {
    await open(page, "about.html");

    const icons = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLLinkElement>(
          'link[rel="icon"], link[rel="apple-touch-icon"]',
        ),
      ].map((link) => link.href),
    );
    expect(icons.map((href) => href.split("/").at(-1))).toEqual([
      "favicon.ico",
      "apple-touch-icon.png",
      "icon-192.png",
    ]);
    // Each one is there. The browser reads each PNG as an image; the .ico is checked by its bytes,
    // as with the network blocked by a route Chromium refuses an <img> of it and WebKit's page
    // crashes, though both show it as the tab's icon.
    for (const href of icons) expect(existsSync(fileURLToPath(href)), href).toBe(true);
    const ico = readFileSync(fileURLToPath(icons[0] ?? ""));
    // An icon file (type 1) of three images, the first a PNG.
    expect([...ico.subarray(0, 6)]).toEqual([0, 0, 1, 0, 3, 0]);
    const first = ico.readUInt32LE(18);
    expect(ico.subarray(first + 1, first + 4).toString("latin1")).toBe("PNG");
    for (const href of icons.slice(1)) {
      const width = await page.evaluate(
        (source) =>
          new Promise<number>((resolve) => {
            const image = new Image();
            image.onload = () => resolve(image.naturalWidth);
            image.onerror = () => resolve(0);
            image.src = source;
          }),
        href,
      );
      expect(width, href).toBeGreaterThan(0);
    }
    expect(existsSync(join(FIXTURE_SITE.dir, "assets", "img", "hero-share.jpg"))).toBe(true);
  });

  test("shows Site Settings' logo beside the name, from the export folder, one line high on phones (HF-1)", async ({
    page,
  }) => {
    await open(page, "about.html");

    const home = page.locator("header.site-header a").first();
    await expect(home).toHaveText("Rosa's Bakery");
    await expect(home).toHaveAttribute("href", "index.html");
    const logo = home.locator("img");
    // Beside the name, it says nothing more to a screen reader.
    await expect(logo).toHaveAttribute("alt", "");
    await expect(logo).toHaveJSProperty("complete", true);
    expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    // WebP, with a JPEG or PNG for a browser without it.
    await expect(home.locator('source[type="image/webp"]')).toHaveCount(1);
    expect(await logo.getAttribute("src")).toMatch(/^assets\/img\/.+\.(jpg|png)$/);

    await page.setViewportSize({ width: 375, height: 700 });
    const header = await page.locator("header.site-header").boundingBox();
    const button = await page.locator("header.site-header .site-menu > summary").boundingBox();
    // The logo no taller than the menu's button: the Header is the one row it was.
    expect(header?.height ?? 0).toBeLessThanOrEqual((button?.height ?? 0) + 24);
  });

  test("loads its styles, fonts, image and script from the export folder", async ({ page }) => {
    await open(page, "index.html");

    await expect(page).toHaveTitle("Rosa's Bakery");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Baked fresh every morning");
    const loadedFonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts]
        .filter((font) => font.status === "loaded")
        .map((font) => `${font.family.replaceAll('"', "")} ${font.weight}`);
    });
    // Inter is a variable font (2.2): one file covers every weight.
    expect(loadedFonts).toContain("Inter 100 900");
    const image = page.getByRole("img", { name: "Green hills under a morning sun" });
    await expect(image).toHaveJSProperty("complete", true);
    expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    // daisyUI's theme reached the page: the primary button is not the browser default.
    const button = page.getByRole("main").getByRole("link", { name: "About us" }).last();
    expect(await button.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
      "rgba(0, 0, 0, 0)",
    );
  });

  test("draws a section with reversed colours on the theme's reversed colours (2.4)", async ({
    page,
  }) => {
    await open(page, "index.html");
    const colours = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const style = getComputedStyle(element);
          return { background: style.backgroundColor, text: style.color };
        });

    const band = page.locator('section[data-theme="wf_inverse"]');
    await expect(band.getByRole("heading", { name: "Fresh every day" })).toBeVisible();
    const onPage = await colours("body");
    const reversed = await colours('section[data-theme="wf_inverse"]');
    // Its own background and text: the theme's reversed colours, not the page's.
    expect(reversed.background).not.toBe("rgba(0, 0, 0, 0)");
    expect(reversed.background).not.toBe(onPage.background);
    expect(reversed.text).not.toBe(onPage.text);
    // Its heading follows the band's text colour, not the page's.
    expect((await colours('section[data-theme="wf_inverse"] h3')).text).toBe(reversed.text);
    // A band across the page, its text in the page's column (max-w-4xl).
    const width = await page.evaluate(() => document.documentElement.clientWidth);
    expect((await band.boundingBox())?.width).toBe(width);
    expect((await band.getByRole("heading").boundingBox())?.width).toBeLessThanOrEqual(896);
  });

  test("shows the shared section on both pages it's placed on, each with its anchor (3.10)", async ({
    page,
  }) => {
    for (const name of ["index.html", "about.html"]) {
      await open(page, name, "#opening-hours");
      const hours = page.locator("#opening-hours");
      await expect(hours, name).toHaveCount(1);
      await expect(hours).toContainText("Open Tuesday to Saturday, 7am to 3pm.");
      // WebKit can jump to the anchor before the page's stylesheet has applied, against the page
      // drawn unstyled, and usually jumps again once it has: once, in CI, it didn't (#2327). The
      // page loads its CSS as it should (a <link> in <head>), and no reproduction of the missed
      // second jump was found, locally or in CI's Linux container. So the check waits for the
      // stylesheet, and if the section still isn't in view, follows the anchor once more.
      await page.waitForFunction(() =>
        [...document.querySelectorAll('link[rel="stylesheet"]')].every(
          (link) => link instanceof HTMLLinkElement && link.sheet !== null,
        ),
      );
      const inView = await hours.evaluate((section) => {
        const { top, bottom } = section.getBoundingClientRect();
        return bottom > 0 && top < window.innerHeight;
      });
      if (!inView) {
        // Shown in the report: if it comes up often, #2327's guard for visitors is ready to build.
        test.info().annotations.push({
          type: "anchor-retry",
          description: `#2327: ${name}'s jump to its anchor landed short, followed again once the stylesheet had applied`,
        });
        await page.evaluate(() => {
          const anchor = window.location.hash;
          window.location.hash = "";
          window.location.hash = anchor;
        });
      }
      await expect(hours).toBeInViewport();
    }
  });

  test("navigates between pages with relative links", async ({ page }) => {
    await open(page, "index.html");

    await mainNavigation(page).getByRole("link", { name: "About us" }).click();

    await expect(page).toHaveURL(/\/about\.html$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("About Rosa's Bakery");
    // Both menus mark the page you're on: the Header's and the Footer's.
    for (const name of ["Main navigation", "Footer navigation"]) {
      await expect(
        page.getByRole("navigation", { name }).getByRole("link", { name: "About us", exact: true }),
      ).toHaveAttribute("aria-current", "page");
    }
  });

  test("sends a renamed page's old address on to the page, from disk too (#862)", async ({
    page,
  }) => {
    await open(page, "our-story.html");

    await expect(page).toHaveURL(/\/about\.html$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("About Rosa's Bakery");
    // On Netlify, a real redirect: forced past the page at the old address.
    const rules = readFileSync(join(FIXTURE_SITE.dir, "_redirects"), "utf8");
    expect(rules).toContain("/our-story.html /about.html 301!");
    expect(rules).toContain("/our-story /about.html 301!");
  });

  test("opens and closes the mobile menu with its button and Escape", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "index.html");
    const menu = disclosure(page, "details[data-wf-menu]", "Menu");
    const home = mainNavigation(page).getByRole("link", { name: "Home" });

    await expect(home).toBeHidden();
    await menu.summary.click();
    await expect(menu.details).toHaveAttribute("open", "");
    await expect(home).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(menu.details).not.toHaveAttribute("open");
    await expect(home).toBeHidden();
    await expect(menu.summary).toBeFocused();
  });

  test("opens a dropdown in the mobile menu by keyboard; Escape closes it before the menu", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "index.html");
    const menu = disclosure(page, "details[data-wf-menu]", "Menu");
    const dropdown = disclosure(
      page,
      "details[data-wf-menu] details[data-wf-dropdown]",
      "Visit us",
    );
    const questions = mainNavigation(page).getByRole("link", { name: "Questions" });

    await menu.summary.click();
    await expect(dropdown.details).not.toHaveAttribute("open");
    await expect(questions).toBeHidden();
    await dropdown.summary.focus();
    await page.keyboard.press("Enter");
    await expect(dropdown.details).toHaveAttribute("open", "");
    await expect(questions).toBeVisible();

    // Screen readers get the open menu and dropdown right too.
    const results = await new AxeBuilder({ page }).include("nav").analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(dropdown.details).not.toHaveAttribute("open");
    await expect(dropdown.summary).toBeFocused();
    await expect(menu.details).toHaveAttribute("open", "");
    await page.keyboard.press("Escape");
    await expect(menu.details).not.toHaveAttribute("open");
    await expect(menu.summary).toBeFocused();
  });

  test("shows the menu's dropdown, button and new-tab link on a wide screen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, "index.html");
    const navigation = mainNavigation(page);
    const dropdown = disclosure(page, "nav > ul details[data-wf-dropdown]", "Visit us");

    await expect(navigation.getByRole("link", { name: "Order a cake" })).toHaveAttribute(
      "href",
      "about.html",
    );
    await dropdown.summary.click();
    await expect(navigation.getByRole("link", { name: "Find us" })).toHaveAttribute(
      "target",
      "_blank",
    );
    await expect(navigation.getByRole("link", { name: "Questions" })).toHaveAttribute(
      "href",
      "index.html#questions",
    );
    // A click elsewhere closes it.
    await page.getByRole("main").click({ position: { x: 5, y: 5 } });
    await expect(dropdown.details).not.toHaveAttribute("open");
    await expect(navigation.getByRole("link", { name: "Find us" })).toBeHidden();

    // So does focus moving on past it (by focus(): WebKit doesn't tab to links by default).
    await dropdown.summary.focus();
    await page.keyboard.press("Enter");
    await expect(dropdown.details).toHaveAttribute("open", "");
    await navigation.getByRole("link", { name: "Order a cake" }).focus();
    await expect(dropdown.details).not.toHaveAttribute("open");
  });

  test.describe("sticky header (F-DS-6)", () => {
    test("stays at the top, with its shadow once the page has scrolled past 80 px", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      const header = page.locator("header.site-header");

      await expect(header).not.toHaveAttribute("data-scrolled");
      await scrollDown(page, 400, "script");
      await expect(header).toHaveAttribute("data-scrolled", "");
      expect(Math.round((await header.boundingBox())?.y ?? -1)).toBe(0);
      await expect
        .poll(() => header.evaluate((element) => getComputedStyle(element).boxShadow))
        .not.toBe("none");
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(header).not.toHaveAttribute("data-scrolled");
    });

    test("keeps an anchor's section in view below it", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      const header = page.locator("header.site-header");

      await openSite(page, FIXTURE_SITE, "index.html", "#questions");

      const height = (await header.boundingBox())?.height ?? 0;
      const target = page.locator("#questions");
      await expect
        .poll(async () => (await target.boundingBox())?.y ?? 0)
        .toBeGreaterThanOrEqual(height - 1);
    });
  });

  test.describe("the section in view (5.10)", () => {
    test("marks the menu's link to the section in view, as the current page's, and unmarks it above", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      // The fixture's menu: Home (this page), and Questions on it, in the Visit us dropdown.
      const questions = mainNavigation(page).locator('a[href="index.html#questions"]');
      const visit = disclosure(page, "header.site-header .menu-horizontal details", "Visit us");
      const background = (locator: ReturnType<Page["locator"]>) =>
        locator.evaluate((element) => getComputedStyle(element).backgroundColor);

      await expect(questions).toHaveCount(2);
      const plain = await background(visit.summary);
      for (const link of await questions.all())
        await expect(link).not.toHaveAttribute("aria-current");

      await openSite(page, FIXTURE_SITE, "index.html", "#questions");
      for (const link of await questions.all()) {
        await expect(link).toHaveAttribute("aria-current", "location");
      }
      // The dropdown holding it is drawn in the menu's active colours, as the current page's link
      // is: not as it was. Browsers write the same colour differently (oklch, or oklab mixed with
      // the link's own), so it's compared with how it looked before.
      await expect.poll(() => background(visit.summary)).not.toBe(plain);
      expect(await background(visit.summary)).not.toBe("rgba(0, 0, 0, 0)");
      // Once its colours have finished changing: midway, axe measures two greys (a slow runner).
      await visit.summary.evaluate((summary) =>
        Promise.all(
          summary
            .getAnimations()
            .filter((each) => each instanceof CSSTransition)
            .map((each) => each.finished),
        ),
      );
      // Accessible as it is: aria-current="location" is the place on this page.
      const results = await new AxeBuilder({ page }).include("header.site-header").analyze();
      expect(results.violations).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, 0));
      for (const link of await questions.all()) {
        await expect(link).not.toHaveAttribute("aria-current");
      }
    });
  });

  test.describe("entrance animations (2.12, F-DS-5)", () => {
    // About motion itself: sections moving in as visitors see them (#1493).
    test.use({ motion: true, reducedMotion: "no-preference" });

    /** The band below the fold that slides up as it is scrolled to. */
    const fresh = (page: Page) =>
      page.locator("section", { has: page.getByRole("heading", { name: "Fresh every day" }) });
    const opacity = (section: ReturnType<typeof fresh>) =>
      section.evaluate((element) => getComputedStyle(element).opacity);

    test("never hides the section in view as the page opens", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      // The Hero's opacity on every frame from the first, before and after webforge.js runs.
      await page.addInitScript(() => {
        const seen: number[] = [];
        Object.assign(window, { heroOpacity: seen });
        const sample = () => {
          const hero = document.querySelector(".site-hero");
          if (hero !== null) seen.push(Number(getComputedStyle(hero).opacity));
          if (seen.length < 60) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await open(page, "index.html");
      const hero = page.locator(".site-hero");

      await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
      await expect(hero).toHaveAttribute("data-wf-shown", "");
      const seen = () =>
        page.evaluate(() => (window as unknown as { heroOpacity: number[] }).heroOpacity);
      await expect.poll(async () => (await seen()).length).toBeGreaterThanOrEqual(30);
      expect(Math.min(...(await seen()))).toBe(1);
    });

    test("moves a section below the fold in as it is scrolled to, once", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      const band = fresh(page);

      await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
      await expect(band).not.toHaveAttribute("data-wf-shown");
      expect(await opacity(band)).toBe("0");
      await band.scrollIntoViewIfNeeded();

      await expect(band).toHaveAttribute("data-wf-shown", "");
      await expect.poll(() => opacity(band)).toBe("1");
      // Scrolled away and back, it stays shown.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(band).toHaveAttribute("data-wf-shown", "");
    });

    test("moves in what ends the page, once scrolled to the bottom (#382 review)", async ({
      page,
    }) => {
      // Tall: the last line never rises far up the view, only into its bottom.
      await page.setViewportSize({ width: 1280, height: 1200 });
      await open(page, "thanks.html");
      const last = page.locator(".site-text", { hasText: "We'll be in touch soon." });

      await expect(page.locator("html")).toHaveAttribute("data-wf-animate", "");
      await expect(last).not.toHaveAttribute("data-wf-shown");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

      await expect
        .poll(() => last.evaluate((element) => getComputedStyle(element).opacity))
        .toBe("1");
      // Moved in, its entrance is done: later changes to it don't wait for its delay.
      await expect(last).toHaveAttribute("data-wf-done", "");
    });

    test("shows everything at once for a visitor who prefers reduced motion", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");

      await expect(page.locator("html")).not.toHaveAttribute("data-wf-animate");
      expect(await opacity(fresh(page))).toBe("1");
    });
  });

  test.describe("hover effects (2.28, ST-7)", () => {
    // About motion itself: a button's lift, at its speed and movement (#1493).
    test.use({ motion: true, reducedMotion: "no-preference" });

    /** The fixture's Button that lifts with a shadow when hovered, slowly and springily. */
    const button = (page: Page) =>
      page.getByRole("main").getByRole("link", { name: "Order online" });
    /** Each property its transitions list, with its time and easing: of two alike, the later. */
    const timings = (target: Locator) =>
      target.evaluate((element) => {
        const style = getComputedStyle(element);
        // An easing has commas of its own, inside its brackets.
        const list = (value: string) => value.split(/,\s*(?![^(]*\))/);
        const durations = list(style.transitionDuration);
        const easings = list(style.transitionTimingFunction);
        return Object.fromEntries(
          list(style.transitionProperty).map((property, index) => [
            property,
            `${durations[index % durations.length]} ${easings[index % easings.length]}`,
          ]),
        );
      });
    /** What is transitioning on `target` now: each property, its time and easing. */
    const running = (target: Locator) =>
      target.evaluate((element) =>
        Object.fromEntries(
          element
            .getAnimations()
            .filter((animation) => animation instanceof CSSTransition)
            .map((transition) => {
              const timing = transition.effect?.getTiming();
              return [transition.transitionProperty, `${timing?.duration} ${timing?.easing}`];
            }),
        ),
      );
    const SPRINGY = "cubic-bezier(0.34, 1.56, 0.64, 1)";
    /** daisyUI's own fade of a button's colours. */
    const FADE = "cubic-bezier(0, 0, 0.2, 1)";

    /** How it looks now, part-way through a transition included. */
    const looks = (page: Page) =>
      button(page).evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          transitions: style.transitionProperty,
          translate: style.translate,
          shadow: style.boxShadow,
        };
      });
    /** Where a lift has to end up. */
    const LIFTED = "0px -4px";

    test("lifts a button with a shadow, at its speed and movement, with CSS only", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "index.html");
      const before = await looks(page);
      // Only what the hover changes takes its speed and movement; the button's colours keep
      // daisyUI's own fade (#2572).
      expect(await timings(button(page))).toEqual({
        color: `0.2s ${FADE}`,
        "background-color": `0.2s ${FADE}`,
        "border-color": `0.2s ${FADE}`,
        transform: `0.2s ${FADE}`,
        translate: `0.5s ${SPRINGY}`,
        "box-shadow": `0.5s ${SPRINGY}`,
      });
      expect(before.translate).toBe("none");
      // Not hovered, nothing lifts it: no animation, and no transition of where it is.
      const still = await ended(button(page), ["translate"]);
      expect(still.animations).toEqual([]);
      expect(still.transitions).not.toContain("translate");
      expect(still.style.translate).toBe("none");

      await button(page).hover();
      // Its end read with what moves it finished, not polled for: in a page drawing no frames the
      // lift stands still part-way, and a poll for its end fails (#2537). So no test sees the lift
      // reach its end by itself; that it moves there, by a transition, the next test checks.
      const after = await ended(button(page), ["translate", "box-shadow"]);
      expect(after.style.translate).toBe(LIFTED);
      expect(after.style["box-shadow"]).not.toBe(before.shadow);
    });

    test("ends its lift where it should with no frame drawn (#2537)", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "index.html");
      // A lift too slow to end in the test's time, as one is in a page drawing no frames, so its
      // transition is still running when read, in every browser, however long the hover takes.
      await button(page).evaluate((element) => {
        (element as HTMLElement).style.transitionDuration = "600s";
      });

      await button(page).hover();

      const after = await ended(button(page), ["translate"]);
      expect(after.transitions).toContain("translate");
      expect(after.style.translate).toBe(LIFTED);
    });

    test("fades only what a plain button does when its stylesheet comes late (#2572)", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "index.html");
      // Beside it, the same button without its hover: what daisyUI alone animates.
      await button(page).evaluate((element) => {
        const plain = element.cloneNode(true) as HTMLElement;
        plain.id = "plain";
        plain.textContent = "Plain";
        plain.className = [...element.classList]
          .filter((name) => !/^(motion-|hover:)/.test(name))
          .join(" ");
        element.after(plain);
      });
      // Drawn with no stylesheet, as a slow one leaves the page, then with it.
      await button(page).evaluate((element) => {
        const sheets = [...document.styleSheets];
        const drawn = () =>
          [element, element.nextElementSibling as Element].map(
            (each) => getComputedStyle(each).color,
          );
        for (const sheet of sheets) sheet.disabled = true;
        drawn();
        for (const sheet of sheets) sheet.disabled = false;
        drawn();
      });

      const plain = await running(page.locator("#plain"));
      const hovers = await running(button(page));
      expect(Object.keys(plain)).toContain("background-color");
      // The same properties; its shadow alone, which the hover changes, at the hover's speed.
      expect(hovers).toEqual({ ...plain, "box-shadow": `500 ${SPRINGY}` });
    });

    test("shows its focus ring at once (#2572)", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "index.html");
      const ring = () =>
        button(page).evaluate((element) => {
          const style = getComputedStyle(element);
          return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineOffset}`;
        });
      const before = await ring();

      // By script, as a key doesn't move focus to a link in WebKit unless the visitor asks for it.
      await button(page).evaluate((element) =>
        (element as HTMLElement).focus({ focusVisible: true } as FocusOptions),
      );

      expect(await button(page).evaluate((element) => element.matches(":focus-visible"))).toBe(
        true,
      );
      expect(await ring()).not.toBe(before);
      expect(await ring()).toMatch(/^solid 2px/);
      expect(
        Object.keys(await running(button(page))).filter((name) => /outline/.test(name)),
      ).toEqual([]);
    });

    test("neither moves nor transitions for a visitor who prefers reduced motion", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "index.html");
      const before = await looks(page);
      // No transition at all, the button's own neither.
      expect(before.transitions).toBe("none");

      await button(page).hover();

      // The shadow still shows, at once; nothing moves.
      await expect.poll(async () => (await looks(page)).shadow).not.toBe(before.shadow);
      const hovered = await looks(page);
      expect(hovered.translate).toBe("none");
      expect(hovered.transitions).toBe("none");
    });
  });

  test.describe("table (6.16c)", () => {
    const table = (page: Page) => page.getByRole("table");

    test("is a table of its columns' headings and cells, the hidden column left out", async ({
      page,
    }) => {
      await open(page, "about.html");

      await expect(table(page).getByRole("columnheader")).toHaveText(["Loaf", "Weight", "Price"]);
      expect(
        await table(page)
          .locator("th")
          .evaluateAll((each) => each.map((th) => th.getAttribute("scope"))),
      ).toEqual(["col", "col", "col"]);
      await expect(table(page).getByRole("row").nth(1).getByRole("cell")).toHaveText([
        "Sourdough",
        "800 g",
        "£4.20",
      ]);
      // A fourth cell, kept in the site, isn't drawn while the Table has three columns.
      await expect(table(page)).not.toContainText("Rosa");
    });

    test("stacks each row as heading and value pairs on a phone, still read as a table", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 800 });
      await open(page, "about.html");

      // Every cell shows its column's heading beside its value, the value under the one before.
      const cells = table(page).getByRole("row").nth(1).getByRole("cell");
      await expect(cells).toHaveCount(3);
      const labels = await cells.evaluateAll((each) =>
        each.map((cell) => getComputedStyle(cell, "::before").content),
      );
      expect(labels.map((label) => label.replace(/\s*\/\s*""$/, ""))).toEqual([
        '"Loaf"',
        '"Weight"',
        '"Price"',
      ]);
      const boxes = await cells.evaluateAll((each) =>
        each.map((cell) => cell.getBoundingClientRect().toJSON() as DOMRect),
      );
      for (const [above, below] of boxes.slice(0, -1).map((box, i) => [box, boxes[i + 1]])) {
        expect(below?.top ?? 0).toBeGreaterThanOrEqual((above?.bottom ?? 0) - 1);
      }
      // Nothing to scroll sideways.
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      // Its headings are still its columns' for a screen reader, though shown no more.
      await expect(table(page).getByRole("columnheader")).toHaveCount(3);

      const results = await new AxeBuilder({ page }).include(".site-table").analyze();
      expect(results.violations).toEqual([]);
    });
  });

  test.describe("tabs (2.11)", () => {
    const list = (page: Page) => page.getByRole("tablist");
    const tab = (page: Page, name: string) => page.getByRole("tab", { name });

    test("opens at a link into a tab not chosen first, with that tab chosen (#395 review)", async ({
      page,
    }) => {
      await open(page, "thanks.html", "#tab-next-collect");

      await expect(tab(page, "Collecting")).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText("Come to the shop from 9 am.")).toBeInViewport();
      await expect(page.getByText("We bake it the day before")).toBeHidden();
    });

    test("shows one panel at a time, moving with the arrow keys, Home and End", async ({
      page,
    }) => {
      await open(page, "thanks.html");

      await expect(list(page)).toBeVisible();
      await expect(tab(page, "Your order")).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tabpanel", { name: "Your order" })).toContainText(
        "We bake it the day before",
      );
      await expect(page.getByText("Come to the shop from 9 am.")).toBeHidden();

      await tab(page, "Your order").focus();
      await page.keyboard.press("ArrowRight");
      await expect(tab(page, "Collecting")).toBeFocused();
      await expect(tab(page, "Collecting")).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText("Come to the shop from 9 am.")).toBeVisible();
      await page.keyboard.press("End");
      await expect(page.getByRole("tabpanel", { name: "Questions" })).toBeVisible();
      await page.keyboard.press("Home");
      await expect(tab(page, "Your order")).toBeFocused();
      // One tab in the Tab order: Tab goes on to the panel, not the next tab.
      await page.keyboard.press("Tab");
      await expect(page.getByRole("tabpanel", { name: "Your order" })).toBeFocused();

      const results = await new AxeBuilder({ page }).include(".site-tabs").analyze();
      expect(results.violations).toEqual([]);
    });
  });

  test.describe("accordion (6.16a)", () => {
    // It needs no script: everything below works with scripts turned off.
    test.use({ javaScriptEnabled: false });

    /** The item whose title is `name`: a <details>, which its <summary> opens with no script. */
    const item = (page: Page, name: string) => {
      const details = page.locator(".site-accordion-item").filter({
        has: page.locator("summary", { hasText: name }),
      });
      return { details, summary: details.locator(":scope > summary") };
    };

    test("opens by pointer and keyboard, one item at a time, with no script", async ({ page }) => {
      await open(page, "thanks.html");
      const allergies = item(page, "Allergies");
      const delivery = item(page, "Delivery");

      // Closed, as it starts.
      await expect(allergies.details).not.toHaveAttribute("open");
      await expect(page.getByText("Our cakes are made with nuts")).toBeHidden();

      await allergies.summary.click();
      await expect(page.getByText("Our cakes are made with nuts")).toBeVisible();

      // One open at a time: opening Delivery by keyboard closes Allergies.
      await delivery.summary.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByText("We deliver within five miles")).toBeVisible();
      await expect(allergies.details).not.toHaveAttribute("open");
      await expect(page.getByText("Our cakes are made with nuts")).toBeHidden();

      // And closes again.
      await page.keyboard.press("Space");
      await expect(delivery.details).not.toHaveAttribute("open");
    });
  });

  test.describe("back-to-top button (F-CM-9)", () => {
    const backToTop = (page: Page) => page.getByRole("link", { name: "Back to top" });
    /**
     * Scrolls two screens down, as a visitor reading on does. Not with the wheel: Firefox's wheel
     * steps can scroll less than a screen, below where the button shows.
     */
    const readOn = async (page: Page) => {
      await page.evaluate(() => window.scrollTo(0, 2 * window.innerHeight));
      await expect
        .poll(() =>
          page.evaluate(() => {
            const { scrollY, innerHeight } = window;
            return scrollY >= innerHeight
              ? "a screen down"
              : `${scrollY} px down of a ${innerHeight} px screen`;
          }),
        )
        .toBe("a screen down");
    };

    test("shows once the page has scrolled a screen, and not on a page that hides it", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "about.html");
      await expect(page.locator("[data-wf-back-to-top]")).toHaveCount(0);

      await open(page, "index.html");
      await expect(backToTop(page)).toBeHidden();
      await readOn(page);
      await expect(backToTop(page)).toBeVisible();
      const results = await new AxeBuilder({ page }).include("[data-wf-back-to-top]").analyze();
      expect(results.violations).toEqual([]);
      // The button is in a landmark, its own nav, like the rest of the page: axe's best-practice
      // landmark rules pass on the whole page (#1153), which `include` above leaves out.
      await expect(page.getByRole("navigation", { name: "Back to top" })).toBeVisible();
      const landmarks = await new AxeBuilder({ page })
        .withRules(["region", "landmark-unique"])
        .analyze();
      expect(landmarks.violations).toEqual([]);
    });

    test("takes a keyboard user back to the top, and the focus with them", async ({
      page,
      browserName,
    }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      await readOn(page);

      await backToTop(page).focus();
      await page.keyboard.press("Enter");

      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
      // The next Tab starts again from the top (WebKit doesn't tab to links by default).
      if (browserName !== "webkit") {
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => document.activeElement?.closest("header") !== null)).toBe(
          true,
        );
      }
    });

    test("jumps back at once for a visitor who prefers less motion", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      await readOn(page);

      await backToTop(page).click();

      // No smooth scroll to wait for.
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });
  });

  test("lays out a gallery four across on a wide page and two on a phone, as before (#1531)", async ({
    page,
  }) => {
    // The fixture's Gallery has none of #1531's settings: the defaults draw it as before.
    const columns = () =>
      page
        .locator("[data-wf-gallery] .site-gallery-image")
        .first()
        .evaluate(
          (image) =>
            getComputedStyle(image.parentElement as HTMLElement).gridTemplateColumns.split(" ")
              .length,
        );
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, "about.html");
    expect(await columns()).toBe(4);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await columns()).toBe(2);
  });

  test.describe("gallery lightbox (2.7a)", () => {
    test("opens an image large, keeps the focus in it, moves with the keys and closes with Esc", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "about.html");
      const images = page.locator("a[data-wf-lightbox-item]");
      const viewer = page.getByRole("dialog", { name: "Image viewer" });
      const status = viewer.locator("[data-wf-lightbox-status]");

      await images.nth(1).click();
      await expect(viewer).toBeVisible();
      await expect(status).toHaveText("2 of 3");
      await expect(viewer.getByRole("img")).toHaveAttribute("alt", "Hills at noon");
      await expect(viewer.getByRole("img")).toHaveAttribute("src", /^assets\/img\//);
      await expect
        .poll(() =>
          viewer.getByRole("img").evaluate((image) => (image as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);

      // A modal: the page behind it is out of reach, so the focus can't leave it. Checked by
      // focus(), not Tab: on macOS, WebKit doesn't tab to buttons, the lightbox's only stops.
      expect(await viewer.evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
      await images.first().evaluate((link) => (link as HTMLElement).focus());
      await expect(images.first()).not.toBeFocused();

      await page.keyboard.press("ArrowRight");
      await expect(status).toHaveText("3 of 3");
      await page.keyboard.press("ArrowRight");
      await expect(status).toHaveText("1 of 3");
      await expect(viewer.locator("[data-wf-lightbox-caption]")).toHaveText(
        "Where our wheat grows",
      );
      await viewer.getByRole("button", { name: "Previous image" }).click();
      await expect(status).toHaveText("3 of 3");

      await page.keyboard.press("Escape");
      await expect(viewer).toBeHidden();
      await expect(images.nth(1)).toBeFocused();
    });

    test("goes to the first and last image with Home and End, keeps the page still and closes with a click beside it", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "about.html");
      const images = page.locator("a[data-wf-lightbox-item]");
      const viewer = page.getByRole("dialog", { name: "Image viewer" });
      const status = viewer.locator("[data-wf-lightbox-status]");
      const overflow = () =>
        page.evaluate(() => getComputedStyle(document.documentElement).overflow);
      const before = await overflow();

      await images.nth(1).click();
      await expect(viewer).toBeVisible();
      await page.keyboard.press("End");
      await expect(status).toHaveText("3 of 3");
      await page.keyboard.press("Home");
      await expect(status).toHaveText("1 of 3");
      // The page behind doesn't scroll while the lightbox is open.
      expect(await overflow()).toBe("hidden");

      // A click beside the image, on the dimmed page, closes it.
      await viewer.click({ position: { x: 10, y: 10 } });
      await expect(viewer).toBeHidden();
      await expect(images.nth(1)).toBeFocused();
      expect(await overflow()).toBe(before);
    });

    test("passes axe with the lightbox open", async ({ page }) => {
      await open(page, "about.html");
      await page.locator("a[data-wf-lightbox-item]").first().click();
      const viewer = page.getByRole("dialog", { name: "Image viewer" });
      await expect(viewer).toBeVisible();
      // Once it has faded in: halfway, axe measures the colours' contrast faded too (macOS).
      await viewer.evaluate((dialog) =>
        Promise.all(
          dialog.getAnimations({ subtree: true }).map((animation) => animation.finished),
        ).then(() => undefined),
      );

      const results = await new AxeBuilder({ page }).include("dialog").analyze();
      expect(results.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual(
        [],
      );
    });
  });

  test.describe("an Image that opens larger (3.20)", () => {
    test("opens its one picture whole, with its caption, and closes with Esc and its button", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "about.html");
      const link = page.getByRole("link", {
        name: "Open a larger image: Hills in a portrait frame",
      });
      const viewer = page.getByRole("dialog", { name: "Image viewer" });

      await link.click();
      await expect(viewer).toBeVisible();
      expect(await viewer.evaluate((dialog) => dialog.matches(":modal"))).toBe(true);
      const shown = viewer.getByRole("img", { name: "Hills in a portrait frame" });
      await expect
        .poll(() => shown.evaluate((img) => (img as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      // Whole: the photo's own 16:10, not the Image's 3:4 frame.
      const box = await shown.boundingBox();
      if (box === null) throw new Error("The larger picture isn't shown");
      expect(box.width / box.height).toBeCloseTo(1.6, 1);
      await expect(viewer.locator("[data-wf-lightbox-caption]")).toHaveText("Our fields");
      // One picture: nowhere to go, nothing to count.
      await expect(viewer.getByRole("button", { name: "Next image" })).toHaveCount(0);
      await expect(viewer.getByRole("button", { name: "Previous image" })).toHaveCount(0);

      await page.keyboard.press("Escape");
      await expect(viewer).toBeHidden();
      await expect(link).toBeFocused();

      await link.click();
      await expect(viewer).toBeVisible();
      await viewer.getByRole("button", { name: "Close" }).first().click();
      await expect(viewer).toBeHidden();
      await expect(link).toBeFocused();
    });

    test("shares one lightbox on the page, each Image showing its own picture in it, with the arrow keys left alone (#646)", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "about.html");
      // One for the page's two Images, none inside them; the Gallery keeps its own.
      await expect(page.locator("dialog[data-wf-lightbox-single]")).toHaveCount(1);
      await expect(page.locator("[data-wf-enlarge] dialog")).toHaveCount(0);
      const viewer = page.getByRole("dialog", { name: "Image viewer" });
      const caption = viewer.locator("[data-wf-lightbox-caption]");
      // Counts the keys anything on the page took for itself: the window hears them last.
      await page.evaluate(() => {
        const counted = window as unknown as { taken: number };
        counted.taken = 0;
        window.addEventListener("keydown", (event) => {
          if (event.defaultPrevented) counted.taken += 1;
        });
      });

      const lane = page.getByRole("link", { name: "Open a larger image: Hills at a set height" });
      await lane.click();
      await expect(viewer).toBeVisible();
      await expect(viewer.getByRole("img")).toHaveAttribute("alt", "Hills at a set height");
      await expect(caption).toHaveText("The lane");
      for (const key of ["ArrowRight", "ArrowLeft", "Home", "End"]) await page.keyboard.press(key);
      expect(await page.evaluate(() => (window as unknown as { taken: number }).taken)).toBe(0);
      await expect(viewer.getByRole("img")).toHaveAttribute("alt", "Hills at a set height");
      await page.keyboard.press("Escape");
      await expect(viewer).toBeHidden();
      await expect(lane).toBeFocused();

      // The other Image opens its own picture and caption in the same lightbox.
      await page
        .getByRole("link", { name: "Open a larger image: Hills in a portrait frame" })
        .click();
      await expect(viewer).toBeVisible();
      await expect(viewer.getByRole("img")).toHaveAttribute("alt", "Hills in a portrait frame");
      await expect(caption).toHaveText("Our fields");
    });
  });

  test.describe("carousel (2.10)", () => {
    // About motion itself: slides scrolling into place, and playing on their own (#1493).
    test.use({ motion: true, reducedMotion: "no-preference" });

    test("names its slides and moves with its buttons and the arrow keys, round past the end", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      // Its clock held until it's stopped: on a slow machine loading the page and reaching the
      // carousel can take its 5 seconds, and the slides would move on before the first press.
      const start = Date.now();
      await page.clock.install({ time: start });
      await page.clock.pauseAt(start + 1_000);
      await open(page, "index.html");
      const { carousel, track, button, scrollLeft } = quotes(page);
      // Stopped first, so only the buttons move it; then the strip's rests run on real time.
      await button("Stop the slides").click();
      await expect(button("Play the slides")).toBeVisible();
      await page.clock.resume();

      // The slides, inside the strip (a group too, named "Slides").
      const slides = carousel.getByRole("group", { name: /^\d of 3$/ });
      await expect(slides).toHaveCount(3);
      await expect(slides.first()).toHaveAccessibleName("1 of 3");
      // Each slide's role on an element that may take it, not on its figure (#1156).
      const roles = await new AxeBuilder({ page })
        .include("[data-wf-carousel]")
        .withRules(["aria-allowed-role"])
        .analyze();
      expect(roles.violations).toEqual([]);
      await button("Next slide").click();
      await expect(carousel.locator("[data-wf-carousel-status]")).toHaveText("2 of 3");
      await expect.poll(scrollLeft).toBeGreaterThan(0);
      await button("Previous slide").click();
      await button("Previous slide").click();
      await expect(carousel.locator("[data-wf-carousel-status]")).toHaveText("3 of 3");

      await track.focus();
      await page.keyboard.press("ArrowRight");
      await expect(carousel.locator("[data-wf-carousel-status]")).toHaveText("1 of 3");
      await expect.poll(scrollLeft).toBe(0);
    });

    test("plays every 5 seconds, its stop button first, and pauses while in use", async ({
      page,
    }) => {
      await page.clock.install();
      await open(page, "index.html");
      const { carousel, button, scrollLeft, slideAt } = quotes(page);
      const current = () => carousel.getAttribute("data-current");

      // The stop button comes before the slides and the other buttons (APG).
      await expect(carousel.getByRole("button").first()).toHaveAccessibleName("Stop the slides");
      await page.clock.runFor(5_000);
      await expect.poll(current).toBe("1");
      // Arrived, before the clock jumps on (its scrolling runs on real time).
      const second = await slideAt(1);
      await expect.poll(scrollLeft).toBe(second);

      await carousel.hover();
      await page.clock.runFor(10_000);
      expect(await current()).toBe("1");
      await page.mouse.move(0, 0);
      await button("Stop the slides").focus();
      await page.clock.runFor(10_000);
      expect(await current()).toBe("1");
    });

    test("never plays for a visitor who prefers reduced motion", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.clock.install();
      await open(page, "index.html");
      const { carousel, button } = quotes(page);

      await expect(button("Play the slides")).toBeVisible();
      await page.clock.runFor(20_000);
      expect(await carousel.getAttribute("data-current")).toBeNull();
    });
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("shows every tab's panel under its label (2.11)", async ({ page }) => {
      await open(page, "thanks.html");

      await expect(page.getByRole("tablist")).toBeHidden();
      for (const label of ["Your order", "Collecting", "Questions"]) {
        await expect(page.getByRole("heading", { name: label })).toBeVisible();
      }
      await expect(page.getByText("Come to the shop from 9 am.")).toBeVisible();
    });

    test("shows a section with an entrance animation, never hidden (2.12)", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      const band = page.locator("section", {
        has: page.getByRole("heading", { name: "Fresh every day" }),
      });

      await expect(page.locator("html")).not.toHaveAttribute("data-wf-animate");
      expect(await band.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
    });

    test("opens an Image's large JPEG from disk when it opens larger (3.20)", async ({ page }) => {
      await open(page, "about.html");

      await page
        .getByRole("link", { name: "Open a larger image: Hills in a portrait frame" })
        .click();

      // The largest fallback, no wider than the 1600 px original.
      await expect(page).toHaveURL(/\/assets\/img\/hero-1600\.jpg$/);
    });

    test("opens a gallery image's full-size file, from disk", async ({ page }) => {
      await open(page, "about.html");

      await page.locator("a[data-wf-lightbox-item]").first().click();

      await expect(page).toHaveURL(/\/assets\/img\/[^/]+\.(jpg|png|webp)$/);
    });

    test("has a back-to-top link that is always there and goes to the top (F-CM-9)", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      const link = page.getByRole("link", { name: "Back to top" });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", "#");

      await scrollDown(page, 900);
      await link.click();

      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });

    test("links a video and a map to their own sites, with no button that does nothing (2.8)", async ({
      page,
    }) => {
      await open(page, "about.html");

      for (const section of [page.locator(".site-video"), page.locator(".site-map")]) {
        await expect(section.getByRole("button")).toHaveCount(0);
      }
      await expect(page.getByRole("link", { name: "Watch on YouTube" })).toHaveAttribute(
        "href",
        "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
      );
      await expect(page.getByRole("link", { name: "Open in Google Maps" })).toHaveAttribute(
        "target",
        "_blank",
      );
      await expect(page.locator("iframe")).toHaveCount(0);
    });

    test("shows the carousel as a strip the keyboard scrolls, without buttons that do nothing", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "index.html");
      const { carousel, track, scrollLeft } = quotes(page);

      await expect(carousel.getByRole("button")).toHaveCount(0);
      // Reached and scrolled by the keyboard alone: a named group in the tab order.
      await expect(track).toHaveAccessibleName("Slides");
      await expect(track).toHaveAttribute("tabindex", "0");
      await track.focus();
      await expect(track).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect.poll(scrollLeft).toBeGreaterThan(0);
    });

    test("opens and closes the mobile menu with its button, a <details> (2.6)", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await open(page, "index.html");
      const menu = disclosure(page, "details[data-wf-menu]", "Menu");
      const home = mainNavigation(page).getByRole("link", { name: "Home" });

      await expect(home).toBeHidden();
      await menu.summary.click();
      await expect(home).toBeVisible();
      await menu.summary.click();
      await expect(home).toBeHidden();
    });

    test("opens a dropdown with its button, from the keyboard too", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await open(page, "index.html");
      const dropdown = disclosure(page, "nav > ul details[data-wf-dropdown]", "Visit us");
      const questions = mainNavigation(page).getByRole("link", { name: "Questions" });

      await expect(questions).toBeHidden();
      await dropdown.summary.focus();
      await page.keyboard.press("Enter");
      await expect(questions).toBeVisible();
    });

    test("keeps the header at the top, and an anchor's section below it", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 600 });
      await open(page, "index.html");
      const header = page.locator("header.site-header");

      await scrollDown(page, 400);
      expect(Math.round((await header.boundingBox())?.y ?? -1)).toBe(0);
      await openSite(page, FIXTURE_SITE, "index.html", "#questions");
      const height = (await header.boundingBox())?.height ?? 0;
      await expect
        .poll(async () => (await page.locator("#questions").boundingBox())?.y ?? 0)
        .toBeGreaterThanOrEqual(height - 1);
    });
  });

  test("loads a video only when the visitor plays it, and a map only when asked (F-CM-4, 2.8)", async ({
    page,
    browserName,
    outsideRequests,
  }) => {
    await open(page, "about.html");
    const video = page.locator(".site-video");
    const map = page.locator(".site-map");
    await expect(video.getByText("YouTube may set cookies once it loads.")).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(outsideRequests.seen()).toEqual([]);

    // With the network blocked, Chromium commits its error page into the player's frame, in another
    // process; Firefox and WebKit commit nothing there.
    const commitsErrorPage = browserName === "chromium";
    const committed = commitsErrorPage
      ? page
          .waitForEvent("framenavigated", {
            predicate: async (frame) =>
              frame.parentFrame() === page.mainFrame() &&
              (await frame
                .frameElement()
                .then((element) =>
                  element.evaluate(
                    (node) => node instanceof Element && node.matches(".site-video iframe"),
                  ),
                )
                .catch(() => false)),
            timeout: 15_000,
          })
          .then(
            () => "committed",
            () => "never committed",
          )
      : undefined;
    await video.getByRole("button", { name: "Play the video from YouTube" }).click();

    const player = video.locator("iframe");
    await expect(player).toHaveAttribute(
      "src",
      "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1",
    );
    await expect(player).toHaveAttribute("title", "A morning at the bakery");
    // The player is the page's active element, and still is once its frame has committed. Not
    // toBeFocused: that also needs the page to hold the window's focus, which Chromium on macOS
    // briefly says it doesn't while the frame swaps process, and once didn't for 5 s (#2534).
    const focused = () =>
      player.evaluate((frame) =>
        document.activeElement === frame
          ? "the player"
          : (document.activeElement?.outerHTML.slice(0, 80) ?? "nothing"),
      );
    await expect.poll(focused).toBe("the player");
    if (committed !== undefined) {
      expect(await committed, "the player's frame, in Chromium").toBe("committed");
      expect(await focused()).toBe("the player");
    }
    // The click is the one request that leaves the computer, to the privacy-enhanced player.
    await expect
      .poll(() => outsideRequests.seen().map(({ url }) => new URL(url).origin))
      .toContain("https://www.youtube-nocookie.com");
    expect(
      outsideRequests
        .take()
        .every(({ url }) => url.startsWith("https://www.youtube-nocookie.com/")),
    ).toBe(true);
    await expect(map.locator("iframe")).toHaveCount(0);

    await map.getByRole("button", { name: "Show the map from Google Maps" }).click();
    await expect(map.locator("iframe")).toHaveAttribute(
      "src",
      /^https:\/\/www\.google\.com\/maps\?q=1%20High%20Street/,
    );
    await expect.poll(() => outsideRequests.seen().length).toBeGreaterThan(0);
    expect(
      outsideRequests.take().every(({ url }) => url.startsWith("https://www.google.com/maps")),
    ).toBe(true);
  });

  test("posts the contact form and the newsletter signup plainly to their services (2.8)", async ({
    page,
  }) => {
    await open(page, "about.html");
    const contact = page.getByRole("form", { name: "Contact form" });
    // The fixture has two signups: one with its form address, one without yet.
    const newsletters = page.getByRole("form", { name: "Newsletter signup" });
    const newsletter = newsletters.first();
    const unset = newsletters.last();

    await expect(contact).toHaveAttribute("action", "https://formspree.io/f/xyzAbc12");
    await expect(contact).toHaveAttribute("method", "post");
    await expect(newsletter).toHaveAttribute("action", "https://example.com/newsletter/signup");
    await expect(contact.getByRole("button", { name: "Send message" })).toBeEnabled();
    await expect(newsletter.getByRole("button", { name: "Sign up" })).toBeEnabled();
    // Without an address the form would post to this page and lose the message: it can't send.
    await expect(unset).not.toHaveAttribute("action");
    await expect(unset).toHaveAttribute("data-wf-form-unset", "noAddress");
    await expect(unset.getByRole("button", { name: "Sign up" })).toBeDisabled();
    // Labelled fields; the honeypot is there but hidden from visitors.
    await expect(contact.getByLabel("Email address")).toHaveAttribute("type", "email");
    await expect(contact.getByLabel("Phone number")).toHaveAttribute("type", "tel");
    await expect(contact.locator('input[name="_gotcha"]')).toBeHidden();
    // The browser checks the required fields itself: an empty form sends nothing.
    await contact.getByRole("button", { name: "Send message" }).click();
    await expect(contact.getByLabel("Name")).toBeFocused();
  });

  test("opens an FAQ answer with the keyboard", async ({ page }) => {
    await open(page, "index.html");
    const question = page.getByText("When are you open?");
    const answer = page.getByText("Tuesday to Sunday, 7am to 3pm.");

    await expect(answer).toBeHidden();
    await question.focus();
    await page.keyboard.press("Enter");

    await expect(answer).toBeVisible();
  });

  for (const name of ["index.html", "about.html"]) {
    test(`has no serious accessibility violations on ${name}`, async ({ page }) => {
      await open(page, name);

      const results = await new AxeBuilder({ page }).analyze();
      const serious = results.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      );

      expect(serious.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
    });
  }
});
