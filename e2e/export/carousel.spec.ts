import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { ended } from "./exported-site.js";
import { CAROUSEL_SITE } from "./sites/carousel.js";
import { expect, openSite, test } from "./test.js";

// The Carousel's dots and its fade on an exported site, opened from disk (#1543), and its last stop
// at the strip's end (#1646). The strip, its buttons and autoplay are exported-site.spec.ts's.

/** Opens the site's page `name` and finds its Carousel's parts. */
async function open(page: Page, name: string, width = 1280, height = 800, hash = "") {
  await page.setViewportSize({ width, height });
  await openSite(page, CAROUSEL_SITE, `${name}.html`, hash);
  const carousel = page.getByRole("region", { name: "Our work" });
  const dots = carousel.getByRole("group", { name: "Choose a slide" });
  return {
    carousel,
    track: carousel.locator("[data-wf-carousel-track]"),
    status: carousel.locator("[data-wf-carousel-status]"),
    button: (label: string) => carousel.getByRole("button", { name: label, exact: true }),
    dots,
    /** The dot marked as the one in view. */
    marked: dots.locator('[aria-current="true"]'),
    slides: carousel.locator("[data-wf-carousel-track] > *"),
    after: page.getByText("After the slides"),
  };
}

const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("Not visible");
  return found;
};

/** How far `after` starts below the bottom of `track`. */
const spaceUnder = async (track: Locator, after: Locator) => {
  const [above, below] = [await box(track), await box(after)];
  return below.y - (above.y + above.height);
};

for (const [name, place] of [
  ["index", "above"],
  ["under", "under"],
] as const) {
  test(`has a dot for each slide ${place} the slides, which goes there and keeps the focus`, async ({
    page,
  }) => {
    const { dots, marked, status, track, button } = await open(page, name);

    await expect(dots.getByRole("button")).toHaveCount(5);
    await expect(marked).toHaveAccessibleName("Slide 1 of 5");
    const [strip, row] = [await box(track), await box(dots)];
    if (place === "above") expect(row.y + row.height).toBeLessThanOrEqual(strip.y);
    else expect(row.y).toBeGreaterThanOrEqual(strip.y + strip.height);

    const third = button("Slide 3 of 5");
    await third.focus();
    const scrolled = await page.evaluate(() => window.scrollY);
    await page.keyboard.press("Enter");
    await expect(status).toHaveText("3 of 5");
    await expect(marked).toHaveAccessibleName("Slide 3 of 5");
    await expect.poll(() => track.evaluate((element) => element.scrollLeft)).toBeGreaterThan(1);
    // The focus stays on the dot, and the page doesn't jump (Firefox can settle a pixel away).
    await expect(third).toBeFocused();
    const jumped = Math.abs((await page.evaluate(() => window.scrollY)) - scrolled);
    expect(jumped).toBeLessThanOrEqual(1);

    // The arrow keys work from a dot too, and the buttons go round past the end.
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(marked).toHaveAccessibleName("Slide 5 of 5");
    await button("Next slide").click();
    await expect(marked).toHaveAccessibleName("Slide 1 of 5");

    expect(
      (await new AxeBuilder({ page }).include("[data-wf-carousel]").analyze()).violations,
    ).toEqual([]);
  });
}

for (const name of ["logos", "logos-off"]) {
  for (const width of [375, 1280]) {
    test(`keeps the page as wide as the window: ${name} at ${width} px`, async ({ page }) => {
      const { slides, track } = await open(page, name, width);

      // Ten logos are wider than the strip, and each one's name is there, hidden (#2973).
      await expect(slides.locator("figcaption")).toHaveCount(10);
      expect(
        await track.evaluate((strip) => strip.scrollWidth - strip.clientWidth),
      ).toBeGreaterThan(width / 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    });
  }
}

test("has a dot for each page of logos, as many as the width has room for, the last one whole", async ({
  page,
}) => {
  const { dots, marked, track, slides, button, status } = await open(page, "logos");

  await expect(dots.getByRole("button")).toHaveCount(3);
  await button("Slides 7 to 10 of 10").click();
  await expect(status).toHaveText("7 to 10 of 10");
  // The last logo isn't cut at the strip's edge (#1646).
  const cut = async () => {
    const [strip, last] = [await box(track), await box(slides.last())];
    return last.x + last.width - (strip.x + strip.width);
  };
  await expect.poll(cut).toBeLessThanOrEqual(1);
  await button("Previous slide").click();
  await expect(marked).toHaveAccessibleName("Slides 5 to 8 of 10");

  // A phone shows two at once: other places to stop, so other dots.
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(dots.getByRole("button")).toHaveCount(5);
  await button("Slides 9 to 10 of 10").click();
  await expect.poll(cut).toBeLessThanOrEqual(1);
});

/** Gives the pages opened next the theme's Spacing `unit`, before their scripts run. */
const useSpacing = (page: Page, unit: string) =>
  page.addInitScript((value) => {
    const set = () => document.documentElement.style.setProperty("--spacing", value);
    // Firefox has the root by now. In the others it's the first element to come.
    if (document.firstElementChild !== null) {
      set();
      return;
    }
    new MutationObserver((_, seen) => {
      seen.disconnect();
      set();
    }).observe(document, { childList: true });
  }, unit);

for (const [name, count, widths] of [
  // 1279 and 1001 leave a slot a fraction of a pixel, which mustn't make a second stop.
  ["logos-four", 4, [1280, 1279, 1001, 768]],
  ["logos-four-medium", 4, [1280, 901]],
  ["logos-four-narrow", 4, [1280]],
  ["logos-two", 2, [375, 376, 767]],
] as const) {
  // A theme's Spacing changes the gaps between the logos: Normal, as the site is, Compact and Roomy.
  for (const spacing of ["0.25rem", "0.225rem", "0.275rem"]) {
    test(`shows ${count} wide logos whole, and keeps them still (${name}, Spacing ${spacing}, #2981)`, async ({
      page,
    }) => {
      await useSpacing(page, spacing);
      for (const width of widths) {
        const { dots, slides, track, button, status } = await open(page, name, width);

        expect(
          await track.evaluate((strip) => Number.parseFloat(getComputedStyle(strip).columnGap)),
        ).toBeCloseTo(Number.parseFloat(spacing) * 4 * 16, 1);
        const image = slides.last().locator("img");
        // Loaded, and wider than 3:1, so it would be cut in a slot that ran past the strip.
        const shape = async () => {
          const { width: across, height: down } = await box(image);
          return down === 0 ? 0 : across / down;
        };
        await expect.poll(shape, `${width} px`).toBeGreaterThan(3);
        const [strip, logo] = [await box(track), await box(image)];
        expect(logo.x + logo.width, `${width} px`).toBeLessThanOrEqual(strip.x + strip.width + 0.5);
        expect(
          await track.evaluate((element) => element.scrollWidth - element.clientWidth),
          `${width} px`,
        ).toBeLessThanOrEqual(1);
        await expect(dots).toBeHidden();
        await button("Next slide").click();
        await expect(status).toHaveText(`1 to ${count} of ${count}`);
        expect(await track.evaluate((element) => element.scrollLeft)).toBe(0);
      }
    });
  }
}

for (const [name, width, stops] of [
  ["logos", 1280, ["1 to 4", "5 to 8", "7 to 10"]],
  ["logos", 375, ["1 to 2", "3 to 4", "5 to 6", "7 to 8", "9 to 10"]],
  ["logos-right-to-left", 1280, ["1 to 4", "5 to 8", "7 to 10"]],
] as const) {
  test(`stops with whole logos at both edges (${name} at ${width} px, #2981)`, async ({ page }) => {
    const { slides, track, button, status } = await open(page, name, width);
    /** How far the logos `shown` ("5 to 8") are from filling the strip, at the worse edge. */
    const off = async (shown: string) => {
      const [from = 0, to = 0] = shown.split(" to ").map(Number);
      const [strip, one, two] = [
        await box(track),
        await box(slides.nth(from - 1)),
        await box(slides.nth(to - 1)),
      ];
      const left = Math.min(one.x, two.x);
      const right = Math.max(one.x + one.width, two.x + two.width);
      return Math.max(Math.abs(left - strip.x), Math.abs(right - strip.x - strip.width));
    };

    for (const shown of [...stops.slice(1), ...stops.slice(0, 1)]) {
      await button("Next slide").click();
      await expect(status).toHaveText(`${shown} of 10`);
      await expect.poll(() => off(shown)).toBeLessThanOrEqual(1);
    }
    for (const shown of stops) {
      await button(`Slides ${shown} of 10`).click();
      await expect.poll(() => off(shown)).toBeLessThanOrEqual(1);
    }
  });
}

test("reaches every slide where text runs from right to left", async ({ page }) => {
  const { slides, track, button, status } = await open(page, "right-to-left");
  /** How far slide `index` is from filling the strip. */
  const off = async (index: number) =>
    Math.abs((await box(slides.nth(index))).x - (await box(track)).x);

  await button("Next slide").click();
  await expect(status).toHaveText("2 of 5");
  await expect.poll(() => off(1)).toBeLessThanOrEqual(1);
  await button("Previous slide").click();
  await button("Previous slide").click();
  await expect(status).toHaveText("5 of 5");
  await expect.poll(() => off(4)).toBeLessThanOrEqual(1);
});

for (const name of ["many-above", "many-under"]) {
  test(`wraps twelve dots on a phone, each large enough to tap (${name})`, async ({ page }) => {
    const { dots, button } = await open(page, name, 375);

    const all = dots.getByRole("button");
    await expect(all).toHaveCount(12);
    const boxes = await all.evaluateAll((each) =>
      each.map((dot) => {
        const { width, height, top } = dot.getBoundingClientRect();
        return { width, height, top };
      }),
    );
    for (const { width, height } of boxes) {
      expect(width).toBeGreaterThanOrEqual(32);
      expect(height).toBeGreaterThanOrEqual(32);
    }
    expect(new Set(boxes.map(({ top }) => top)).size).toBe(2);
    const sideways = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await sideways()).toBeLessThanOrEqual(0);
    await button("Slide 12 of 12").click();
    await expect(button("Slide 12 of 12")).toHaveAttribute("aria-current", "true");
    expect(await sideways()).toBeLessThanOrEqual(0);
  });
}

test("shows dots above the slides on the first screen, however tall the picture", async ({
  page,
}) => {
  const { dots, track } = await open(page, "full", 1920, 1080);

  // The picture alone nearly fills the screen: under it, the dots would start below.
  const strip = await box(track);
  expect(strip.y + strip.height).toBeGreaterThan(1080 - 32);
  await expect(dots).toBeInViewport({ ratio: 1 });
});

test.describe("the order of Tab", () => {
  // Quarantined on macOS (#2988): WebKit's Tab doesn't stop at buttons there, as Safari's doesn't by
  // default, so it goes from "Previous slide" straight past the dots.
  test.fixme(
    ({ browserName }) => browserName === "webkit" && process.platform === "darwin",
    "#2988: WebKit's Tab skips buttons on macOS",
  );

  const dotNames = (total: number) =>
    Array.from({ length: total }, (_, index) => `Slide ${index + 1} of ${total}`);

  for (const [name, order] of [
    ["index", ["Previous slide", ...dotNames(5), "Next slide", "Slides"]],
    ["under", ["Previous slide", "Next slide", "Slides", ...dotNames(5)]],
    ["fading-above", ["Previous slide", ...dotNames(5), "Next slide"]],
    ["fading-under", ["Previous slide", "Next slide", ...dotNames(10)]],
  ] as const) {
    test(`is the order on screen (${name})`, async ({ page }) => {
      const { carousel, button } = await open(page, name);
      await button("Previous slide").focus();
      const reached: string[] = [];
      for (;;) {
        const label = await carousel.evaluate((root) => {
          const at = document.activeElement;
          return root.contains(at) ? (at?.getAttribute("aria-label") ?? "") : null;
        });
        if (label === null) break;
        reached.push(label);
        await page.keyboard.press("Tab");
      }
      expect(reached).toEqual(order);
    });
  }
});

test.describe("fading", () => {
  // About motion itself: one slide fading into the next (#1493).
  test.use({ motion: true, reducedMotion: "no-preference" });

  test("fades from one slide to the next in one place, and round past the end", async ({
    page,
  }) => {
    const { slides, track, button, status, marked } = await open(page, "fading-above");
    const [first, second] = [slides.nth(0), slides.nth(1)];
    await expect(track).toHaveAttribute("data-fading", "");
    // A swipe across is the script's; scrolling the page and pinching to zoom stay the browser's.
    expect(await track.evaluate((strip) => getComputedStyle(strip).touchAction)).toBe(
      "pan-y pinch-zoom",
    );
    // Nothing fades as the page opens.
    const atRest = await ended(second, ["opacity"]);
    expect(atRest.transitions).toEqual([]);
    expect(atRest.style.opacity).toBe("0");

    // Read as it starts, in one go: both are part-way.
    const during = await carouselMove(page);
    expect(during.transitions).toEqual(["opacity", "opacity"]);
    await expect(status).toHaveText("2 of 5");
    expect((await ended(first, ["opacity"])).style.opacity).toBe("0");
    expect((await ended(second, ["opacity"])).style.opacity).toBe("1");
    await expect(first).toHaveAttribute("inert", "");
    const [one, two] = [await box(first), await box(second)];
    expect(two).toEqual(one);

    await button("Previous slide").click();
    await button("Previous slide").click();
    await expect(marked).toHaveAccessibleName("Slide 5 of 5");
    await expect(slides.nth(4)).not.toHaveAttribute("inert");
    expect(await track.evaluate((element) => element.scrollLeft)).toBe(0);
  });

  test("changes at once for a visitor who prefers reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { slides } = await open(page, "fading-above");

    expect((await carouselMove(page)).transitions).toEqual([]);
    expect(await slides.nth(1).evaluate((slide) => getComputedStyle(slide).opacity)).toBe("1");
    // In reversed colours, with nothing part-way through a fade.
    expect(
      (await new AxeBuilder({ page }).include("[data-wf-carousel]").analyze()).violations,
    ).toEqual([]);
  });

  test("plays by itself, and pauses while the pointer or the focus is on it, dots included", async ({
    page,
  }) => {
    await page.clock.install();
    const { carousel, slides, button } = await open(page, "playing");
    const current = () => carousel.getAttribute("data-current");

    await page.clock.runFor(5_000);
    await expect.poll(current).toBe("1");
    await expect(slides.nth(1)).not.toHaveAttribute("inert");
    await carousel.hover();
    await page.clock.runFor(10_000);
    expect(await current()).toBe("1");
    await page.mouse.move(0, 0);
    await button("Slide 3 of 3").focus();
    await page.clock.runFor(10_000);
    expect(await current()).toBe("1");
  });
});

/**
 * Presses Next on the page's Carousel and says what's then changing on its first two slides, in one
 * go: a transition read a round trip later may have ended.
 */
function carouselMove(page: Page) {
  return page.evaluate(() => {
    document.querySelector<HTMLElement>("[data-wf-carousel-next]")?.click();
    const track = document.querySelector("[data-wf-carousel-track]");
    return {
      transitions: [...(track?.children ?? [])]
        .slice(0, 2)
        .flatMap((slide) => slide.getAnimations())
        .map((animation) =>
          animation instanceof CSSTransition ? animation.transitionProperty : "other",
        ),
    };
  });
}

test("loads a fading Carousel's pictures as they're reached, not all at once", async ({
  page,
  browserName,
}) => {
  const { slides, track, button } = await open(page, "fading-under", 375);
  const loaded = () =>
    slides.evaluateAll((all) =>
      all.flatMap((slide, index) => {
        const image = slide.querySelector("img");
        return image?.complete === true && image.naturalWidth > 0 ? [index] : [];
      }),
    );

  await expect.poll(loaded).toEqual(expect.arrayContaining([0, 1, 9]));
  await expect(track.locator("[data-waiting]")).toHaveCount(7);
  // The far ones haven't loaded. Chromium starts on those nearest the first before the script has
  // run, as it does for any strip.
  const far = [6, 7, 8];
  expect((await loaded()).filter((index) => far.includes(index))).toEqual([]);
  // Nor are they on their way, which only WebKit doesn't say: it names a file it hasn't asked for.
  if (browserName !== "webkit") {
    for (const index of far) {
      await expect(slides.nth(index).locator("img")).toHaveJSProperty("currentSrc", "");
    }
  }
  // One far from the first: it and those beside it load as it's shown.
  await button("Slide 6 of 10").click();
  await expect.poll(loaded).toEqual(expect.arrayContaining([4, 5, 6]));
  await expect(slides.nth(5)).toBeInViewport();
});

test("shows a fading Carousel's slide that a link goes to", async ({ page }) => {
  const { slides, marked } = await open(page, "fading-under", 1280, 800, "#fourth");

  await expect(marked).toHaveAccessibleName("Slide 4 of 10");
  await expect(slides.nth(3)).not.toHaveAttribute("inert");
  await expect(slides.nth(3)).toBeInViewport();
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });
  // Only Chromium takes a finger's drag from a test (its DevTools protocol).
  test.skip(({ browserName }) => browserName !== "chromium", "No way to drag a finger here");

  test("a swipe across a fading Carousel moves it, and one up the page scrolls the page", async ({
    page,
  }) => {
    const { track, status, carousel } = await open(page, "fading-under", 375, 400);
    const cdp = await page.context().newCDPSession(page);
    const { x, y, width, height } = await box(track);
    const [cx, cy] = [x + width / 2, y + height / 2];
    const drag = async (dx: number, dy: number) => {
      const point = (part: number) => [{ x: cx + dx * part, y: cy + dy * part }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
      for (const part of [0.25, 0.5, 0.75, 1]) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(part) });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };

    await drag(-120, 5);
    await expect(status).toHaveText("2 of 10");
    await drag(120, 5);
    await expect(status).toHaveText("1 of 10");
    await drag(5, -100);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(await carousel.getAttribute("data-current")).toBe("0");
  });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("shows no dots and leaves no gap for them, and a fading Carousel is a strip that scrolls", async ({
    page,
  }) => {
    const off = await open(page, "off");
    const space = await spaceUnder(off.track, off.after);

    const under = await open(page, "under");
    await expect(under.dots).toBeHidden();
    expect(await spaceUnder(under.track, under.after)).toBeCloseTo(space, 1);

    const fading = await open(page, "fading-under");
    expect(await spaceUnder(fading.track, fading.after)).toBeCloseTo(space, 1);
    const [first, second] = [await box(fading.slides.nth(0)), await box(fading.slides.nth(1))];
    expect(second.x).toBeGreaterThanOrEqual(first.x + first.width);
    await expect(fading.track).toHaveAttribute("tabindex", "0");
  });
});
