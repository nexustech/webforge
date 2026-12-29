import type { Page } from "@playwright/test";
import { HERO_OVERLAY_SITE } from "./sites/hero-overlay.js";
import { colourOf, expect, openSite, test } from "./test.js";

// The Hero's Overlay (HH-3) on an exported site, opened from disk: over its picture at the strength
// and in the colour chosen, its text in the colour that suits it, and a Hero saved before at the
// Neutral 70% it always had.

/** A Hero's overlay as the browser draws it: its colour's alpha, and its text's colour. */
const drawn = (page: Page, at: number) =>
  page
    .locator(".site-hero")
    .nth(at)
    .evaluate((hero) => {
      const layer = hero.querySelector(":scope > div.absolute.inset-0");
      const copy = hero.querySelector(":scope > .hero-content");
      const background = layer === null ? "" : getComputedStyle(layer).backgroundColor;
      // The last number of the colour: its alpha, in rgba() or a colour function's "/ a".
      const alpha = /[,/]\s*([\d.]+)\)$/.exec(background)?.[1];
      return {
        alpha: alpha === undefined ? 1 : Number(alpha),
        text: copy === null ? "" : getComputedStyle(copy).color,
        body: getComputedStyle(document.body).color,
      };
    });

test("draws each Hero's Overlay at its strength, in its colour, with readable text", async ({
  page,
}) => {
  await openSite(page, HERO_OVERLAY_SITE, "index.html");

  // Medium in the page's colour: 40%, the text in the page's own colour.
  const chosen = await drawn(page, 0);
  expect(chosen.alpha).toBeCloseTo(0.4, 2);
  expect(chosen.text).toBe(chosen.body);

  // Saved before: the Neutral colour at 70%, the text in Neutral's content colour.
  const before = await drawn(page, 1);
  expect(before.alpha).toBeCloseTo(0.7, 2);
  expect(before.text).not.toBe(before.body);
});

test("draws a Hero's words in the Text colour chosen on it, and its buttons in the overlay's (#3076)", async ({
  page,
}) => {
  await openSite(page, HERO_OVERLAY_SITE, "index.html");
  const hero = (name: string) =>
    page.locator(".site-hero").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const coloured = hero("Hero coloured");
  const accent = await colourOf(coloured, "var(--color-accent)");
  const overlays = await colourOf(coloured, "var(--color-neutral-content)");
  expect(accent).not.toBe(overlays);

  for (const words of ["Hero coloured", "Fresh bread.", "No booking needed"]) {
    await expect(coloured.getByText(words, { exact: true })).toHaveCSS("color", accent);
  }
  await expect(coloured.getByRole("link", { name: "Book a table" })).toHaveCSS("color", overlays);

  const titled = hero("Hero titled");
  await expect(titled.getByRole("heading")).toHaveCSS(
    "color",
    await colourOf(titled, "var(--color-secondary)"),
  );
  await expect(titled.getByText("Fresh bread.")).toHaveCSS("color", accent);
  // One saved before, with none chosen, as it was.
  await expect(hero("Hero before").getByText("Fresh bread.")).toHaveCSS("color", overlays);
});

test("sets a Hero's text at the bottom of its picture, inside its padding (HH-6)", async ({
  page,
}) => {
  await openSite(page, HERO_OVERLAY_SITE, "index.html");
  const middle = page.locator(".site-hero").nth(0);
  const bottom = page.locator(".site-hero").nth(2);

  const gap = async (hero: typeof middle) =>
    hero.evaluate((section) => {
      const copy = section.querySelector(":scope > .hero-content");
      if (copy === null) return { below: Number.NaN, above: Number.NaN, padding: Number.NaN };
      const outer = section.getBoundingClientRect();
      const inner = copy.getBoundingClientRect();
      return {
        below: outer.bottom - inner.bottom,
        above: inner.top - outer.top,
        padding: Number.parseFloat(getComputedStyle(section).paddingBottom),
      };
    });

  // In the middle: as much room above the text as below.
  const centred = await gap(middle);
  expect(Math.abs(centred.above - centred.below)).toBeLessThan(2);
  // At the bottom: the section's padding below it, and the rest of the picture above.
  const low = await gap(bottom);
  expect(low.below).toBeCloseTo(low.padding, 0);
  expect(low.above).toBeGreaterThan(low.below);
});

test("draws a Hero's two buttons beside each other, each to its link, the second in the text's colour (HH-5)", async ({
  page,
}) => {
  await openSite(page, HERO_OVERLAY_SITE, "index.html");
  const hero = page.locator(".site-hero").nth(3);
  const first = hero.getByRole("link", { name: "See the menu" });
  const second = hero.getByRole("link", { name: "Book a table" });

  await expect(first).toHaveAttribute("href", "https://example.com/menu");
  await expect(second).toHaveAttribute("href", "https://example.com/book");
  // Side by side on a wide window, the second after the first.
  const [one, two] = [await first.boundingBox(), await second.boundingBox()];
  expect(two?.x ?? 0).toBeGreaterThan((one?.x ?? 0) + (one?.width ?? 0));
  expect(Math.abs((two?.y ?? 0) - (one?.y ?? 0))).toBeLessThan(2);
  // Outlined, in the text's colour on the picture, not the brand colour, once it has settled:
  // daisyUI's buttons ease their colour and border over 0.2 s, and WebKit can be read mid-way
  // (#1488). As pixels: browsers write the same colour in different spaces (oklab, oklch).
  const looks = () =>
    second.evaluate((link) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const pixel = (color: string) => {
        if (context === null) return [];
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data];
      };
      const style = getComputedStyle(link);
      const text = getComputedStyle(link.closest(".hero-content") ?? link).color;
      return { color: pixel(style.color), border: pixel(style.borderTopColor), text: pixel(text) };
    });
  const near = (a: readonly number[], b: readonly number[]) =>
    a.length === 4 && a.every((channel, at) => Math.abs(channel - (b[at] ?? -10)) <= 2);
  await expect
    .poll(async () => {
      const seen = await looks();
      return near(seen.color, seen.text) && near(seen.border, seen.text)
        ? "the text's colour"
        : `${seen.color} and ${seen.border} vs ${seen.text}`;
    })
    .toBe("the text's colour");

  // On a phone, the two never overlap and stay in the window: side by side while they fit, the
  // second under the first when they don't.
  for (const width of [320, 280]) {
    await page.setViewportSize({ width, height: 640 });
    const [a, b] = [await first.boundingBox(), await second.boundingBox()];
    if (a === null || b === null) throw new Error("A button isn't shown");
    const beside = b.x >= a.x + a.width;
    const under = b.y >= a.y + a.height;
    expect(beside || under, `${width} px`).toBe(true);
    expect(Math.max(a.x + a.width, b.x + b.width), `${width} px`).toBeLessThanOrEqual(width);
  }
});
