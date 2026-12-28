import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { boxOf, useSpacing } from "./exported-site.js";
import { MOST_IN_WALL, TESTIMONIALS_SITE } from "./sites/testimonials.js";
import { expect, openSite, test } from "./test.js";

// Testimonials on an exported site, opened from disk, in each browser: one at a time (#1597), as a
// wall (#1601), and ratings in every layout (#1532, #1599). What the strip's script does for any
// slides is carousel.spec.ts's.

type Box = Awaited<ReturnType<typeof boxOf>>;

const section = (page: Page, title: string) =>
  page
    .locator(".site-testimonials")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const cardsOf = (wall: Locator) => wall.locator(".wf-wall > *");
const boxesOf = (cards: Locator) =>
  cards.evaluateAll((all) =>
    all.map((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return { x, y, width, height, pieces: card.getClientRects().length };
    }),
  );
/** Where each column of `boxes` starts, from the left. */
const columnsOf = (boxes: readonly Box[]) =>
  [...new Set(boxes.map(({ x }) => Math.round(x)))].sort((a, b) => a - b);

for (const [width, most] of [
  [1366, 3],
  [1024, 3],
  [960, 2],
  [768, 2],
  [375, 1],
] as const) {
  test(`lays a wall of any number out with no hole and no card split, at ${width} px (#1601)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openSite(page, TESTIMONIALS_SITE, "index.html");
    for (let count = 1; count <= MOST_IN_WALL; count++) {
      const wall = section(page, `Wall of ${count}`);
      const boxes = await boxesOf(cardsOf(wall));
      expect(boxes, `${count}`).toHaveLength(count);
      expect(
        boxes.every(({ pieces }) => pieces === 1),
        `${count}: split`,
      ).toBe(true);
      const starts = columnsOf(boxes);
      // Every column starts level.
      const tops = starts.map((x) =>
        Math.min(...boxes.filter((box) => Math.abs(box.x - x) < 1).map(({ y }) => y)),
      );
      if (count >= 4)
        expect(Math.max(...tops) - Math.min(...tops), `${count}: level`).toBeLessThan(1);
      // Four go in two columns, as a browser would leave the third empty.
      const inColumns = count >= 4 && most > 1;
      if (inColumns) expect(starts, `${count}`).toHaveLength(count === 4 ? 2 : most);
      // The same space each side of what's there: a row or two columns stand in the middle.
      const row = await boxOf(wall.locator(".mx-auto").first());
      const first = boxes.filter(({ y }) => Math.abs(y - (boxes[0]?.y ?? 0)) < 1);
      const top = inColumns ? boxes : first;
      const left = Math.min(...top.map(({ x }) => x)) - row.x;
      const right = row.x + row.width - Math.max(...top.map((box) => box.x + box.width));
      expect(Math.abs(left - right), `${count}: centred`).toBeLessThanOrEqual(1);
      for (const [index, card] of boxes.entries()) {
        const before = boxes[index - 1];
        if (before === undefined) continue;
        const under = card.y >= before.y + before.height;
        // In the testimonials' order: down each column, then the next one.
        if (inColumns) {
          expect(card.x > before.x + 1 || (Math.abs(card.x - before.x) < 1 && under)).toBe(true);
          if (under) expect(card.y - before.y - before.height).toBeCloseTo(24, 0);
        } else {
          expect(under || card.x >= before.x + before.width).toBe(true);
        }
      }
      // Each as tall as its own words: the second quote is far longer than the first.
      if (count > 1) expect(boxes[1]?.height).toBeGreaterThan((boxes[0]?.height ?? 0) + 24);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test.describe("with motion", () => {
  test.use({ motion: true, reducedMotion: "no-preference" });

  test("draws a card lifted in any column of a wall whole, its shadow too (#1601)", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await openSite(page, TESTIMONIALS_SITE, "index.html");
    const reader = await context.newPage();
    /** The colours down the middle of `clip` on the page, from its top. */
    const down = async (clip: Box) => {
      const png = (await page.screenshot({ clip })).toString("base64");
      return reader.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const drawing = canvas.getContext("2d");
        if (drawing === null) throw new Error("No canvas to read colours with");
        drawing.drawImage(image, 0, 0);
        return Array.from({ length: image.height }, (_, y) =>
          [...drawing.getImageData(0, y, 1, 1).data].slice(0, 3).join(),
        );
      }, png);
    };
    // Two columns, and three uneven and full: every place a card can have in one.
    const places = [4, 5, MOST_IN_WALL].flatMap((count) =>
      Array.from({ length: count }, (_, index) => ({ count, index })),
    );
    for (const { count, index } of places) {
      const card = cardsOf(section(page, `Wall of ${count}`)).nth(index);
      const name = `card ${index + 1} of ${count}`;
      await page.mouse.move(0, 0);
      await card.evaluate((element) => element.scrollIntoView({ block: "center" }));
      const rest = await boxOf(card);
      await card.hover();
      await expect.poll(async () => rest.y - (await boxOf(card)).y).toBeCloseTo(4, 1);
      const middle = Math.round(rest.x + rest.width / 2);
      // From above where the card was, to under where it is: the page, then the card.
      const above = await down({ x: middle, y: Math.floor(rest.y) - 12, width: 4, height: 20 });
      const page_ = above[0];
      const own = above.at(-1);
      expect(own, name).not.toBe(page_);
      expect(above[10], `${name}: its lifted top`).toBe(own);
      // Its shadow falls on the page under it.
      const under = Math.ceil(rest.y + rest.height);
      const below = await down({ x: middle, y: under, width: 4, height: 24 });
      expect(below[1], `${name}: its shadow`).not.toBe(page_);
    }
  });
});

/** Opens the page `name` of one at a time, and finds the strip's parts. */
async function open(page: Page, name: string, width = 1280) {
  await page.setViewportSize({ width, height: 800 });
  await openSite(page, TESTIMONIALS_SITE, `${name}.html`);
  const strip = page.locator("[data-wf-carousel]");
  return {
    strip,
    track: strip.locator("[data-wf-carousel-track]"),
    slides: strip.locator("[data-wf-carousel-track] > *"),
    controls: strip.locator("[data-wf-carousel-controls]"),
    dots: strip.getByRole("group", { name: "Choose a slide" }),
    status: strip.locator("[data-wf-carousel-status]"),
    button: (label: string) => strip.getByRole("button", { name: label, exact: true }),
    after: page.getByText("After the testimonials"),
  };
}

/** Which slide fills the strip, or -1 between two. */
const inView = async (track: Locator, slides: Locator) => {
  const { x } = await boxOf(track);
  return (await boxesOf(slides)).findIndex((slide) => Math.abs(slide.x - x) <= 1);
};

for (const name of ["single", "single-under"]) {
  for (const [width, spacing] of [
    [1280, "0.225rem"],
    [1280, "0.275rem"],
    [375, "0.25rem"],
  ] as const) {
    test(`shows one testimonial at a time and moves by a whole one (${name}, ${width} px, ${spacing}, #1597)`, async ({
      page,
    }) => {
      await useSpacing(page, spacing);
      const { strip, track, slides, dots, status, button, after, controls } = await open(
        page,
        name,
        width,
      );
      await expect(strip).toHaveAccessibleName("What people say");
      await expect(slides).toHaveCount(4);
      const [frame, first] = [await boxOf(track), await boxOf(slides.first())];
      expect(first.width).toBeCloseTo(frame.width, 0);
      // Every quote starts level, a short one too, and nothing moves as they change.
      const starts = await strip
        .locator(".site-testimonial")
        .evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().y)));
      expect(new Set(starts).size).toBe(1);
      const still = async () => [
        await boxOf(controls),
        await boxOf(dots),
        await boxOf(track),
        await boxOf(after),
      ];
      const before = await still();

      await expect(dots.getByRole("button")).toHaveCount(4);
      await button("Next slide").click();
      await expect(status).toHaveText("2 of 4");
      await expect.poll(() => inView(track, slides)).toBe(1);
      // Focused first: WebKit, as Safari, gives a button that's clicked no focus.
      await dots.getByRole("button").nth(3).focus();
      await dots.getByRole("button").nth(3).click();
      await expect.poll(() => inView(track, slides)).toBe(3);
      await page.keyboard.press("ArrowLeft");
      await expect.poll(() => inView(track, slides)).toBe(2);
      expect(await still()).toEqual(before);

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(
        (await new AxeBuilder({ page }).include(".site-testimonials").analyze()).violations,
      ).toEqual([]);
    });
  }
}

test("one testimonial has nothing to move to: no arrows and no dots (#1597)", async ({ page }) => {
  const { controls, dots, slides } = await open(page, "single-one");
  await expect(slides).toHaveCount(1);
  await expect(page.locator(".site-testimonial")).toBeVisible();
  await expect(controls.getByRole("button", { name: "Next slide" })).toBeHidden();
  await expect(dots).toBeHidden();
});

test.describe("with no script", () => {
  test.use({ javaScriptEnabled: false });

  test("still scrolls to every testimonial, each stopping whole (#1597)", async ({ page }) => {
    const { track, slides, controls } = await open(page, "single", 375);
    await expect(controls).toBeHidden();
    await track.focus();
    await expect(track).toBeFocused();
    await expect(track).toHaveCSS("scroll-snap-type", /x mandatory/);
    await expect(slides.last()).toHaveCSS("scroll-snap-align", /start|center/);
    await track.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
    await expect.poll(() => inView(track, slides)).toBe(3);
  });
});

for (const width of [1366, 768, 375]) {
  test(`keeps a photo's shape beside a long text, at ${width} px (#3034)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const [file, count] of [
      ["ratings.html", 30],
      ["team.html", 2],
    ] as const) {
      await openSite(page, TESTIMONIALS_SITE, file);
      const photos = page.locator(".site-testimonial img, .site-team-member img");
      await expect(photos).toHaveCount(count);
      for (const box of await boxesOf(photos)) expect(box.width, file).toBeCloseTo(box.height, 0);
    }
  });
}

test("ratings are read out once, claim nothing to search engines, and pass axe (#1532, #1599)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSite(page, TESTIMONIALS_SITE, "ratings.html");
  const cards = section(page, "cards on the page");
  const spoken = await cards.ariaSnapshot();
  expect(spoken.match(/Rated 4\.7 out of 5/g)).toHaveLength(1);
  expect(spoken).toContain("from 120 reviews");
  expect(spoken.match(/Rated 5 out of 5/g)).toHaveLength(1);
  expect(await page.content()).not.toMatch(/aggregateRating|ratingValue|"Review"|itemprop/i);
  expect(
    (await new AxeBuilder({ page }).include(".site-testimonials").analyze()).violations,
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);
});

test("a filled star is told from an empty one in a visitor's own colours, and on paper (#1532)", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSite(page, TESTIMONIALS_SITE, "ratings.html");
  // The third testimonial has three of five.
  const row = section(page, "cards on the page").locator(".site-testimonial").nth(2);
  const stars = row.locator("div:has(> .sr-only) > svg");
  const drawn = () =>
    stars.evaluateAll((all) =>
      all.map((star) => {
        const { fill, stroke, visibility } = getComputedStyle(star);
        return { filled: fill === stroke, stroke, visibility };
      }),
    );
  const filled = [true, true, true, false, false];
  for (const media of [{ media: "print" }, { media: "screen", forcedColors: "active" }] as const) {
    if (browserName === "webkit" && "forcedColors" in media) continue;
    await page.emulateMedia(media);
    const each = await drawn();
    expect(each.map((star) => star.filled)).toEqual(filled);
    expect(each.every((star) => star.visibility === "visible")).toBe(true);
    if (!("forcedColors" in media)) continue;
    const text = await page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.color = "CanvasText";
      document.body.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    });
    expect(new Set(each.map((star) => star.stroke))).toEqual(new Set([text]));
  }
});
