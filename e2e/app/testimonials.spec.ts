import type { Page } from "@playwright/test";
import type { NodeDoc } from "@webforge/model";
import { boxOf, drag } from "./drag.js";
import { editor } from "./editor.js";
import { sizeWindow } from "./fits.js";
import { expect, type SiteFile, test } from "./test.js";

// Testimonials on the canvas: a wall counts and lays out what the site will show (#1601), takes a
// card dropped on either side of another, and one at a time shows them one under another (#1597).

let page: Page;

test.beforeEach(async ({ app, page: window }) => {
  page = window;
  await sizeWindow(app, page, { width: 1366, height: 768 });
});

const canvas = () => editor(page).canvas;

/** A site whose home page holds a Testimonials in `variant` of `items`. */
const testimonials = (variant: string, items: readonly NodeDoc[]): SiteFile => ({
  name: "Testimonials",
  build: (site) => {
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    home.doc.content = [
      {
        type: "Testimonials",
        props: { id: "said", variant, title: "Kind words", contentWidth: "wide", items },
      },
    ];
  },
});

const LONG = "They came out on a Sunday, and had it going again within the hour. ".repeat(2).trim();
/** A testimonial by `name`, its quote short or long. */
const by = (
  name: string,
  long = false,
  props: Readonly<Record<string, unknown>> = {},
): NodeDoc => ({
  type: "Testimonial",
  props: { id: name.toLowerCase(), quote: long ? LONG : "Lovely.", name, role: "", ...props },
});

const names = () =>
  canvas()
    .locator(".site-testimonial figcaption > :first-child")
    .allTextContents()
    .then((all) => all.map((name) => name.trim()));
const card = (name: string) =>
  canvas()
    .locator(".site-testimonial")
    .filter({ has: canvas().getByText(name, { exact: true }) });

test.describe("a wall", () => {
  test.use({
    siteFile: testimonials("wall", [
      by("Ana"),
      by("Ben", true),
      by("Cara"),
      by("Dev", true, { hidden: true }),
      by("Eve"),
    ]),
  });

  test("counts only what the site shows, and takes a card dropped before or after another (#1601)", async () => {
    test.setTimeout(150_000);
    await expect.poll(names).toEqual(["Ana", "Ben", "Cara", "Dev", "Eve"]);
    // Four a visitor sees: two columns, the unpublished one among them.
    const wall = canvas().locator(".wf-wall");
    await expect(wall).toHaveCSS("column-count", "2");

    // A point `across` and `down` `name`'s card, found before the drag, which moves the cards.
    const on = async (name: string, across: number, down: number) => {
      const box = await boxOf(card(name), name);
      return { x: box.x + box.width * across, y: box.y + box.height * down };
    };
    // Grabbed by its left padding, clear of its text.
    await drag(page, card("Eve"), await on("Ana", 0.2, 0.1), 0.02);
    await expect.poll(names).toEqual(["Eve", "Ana", "Ben", "Cara", "Dev"]);
    await drag(page, card("Eve"), await on("Ben", 0.8, 0.9), 0.02);
    await expect.poll(names).toEqual(["Ana", "Ben", "Eve", "Cara", "Dev"]);
  });
});

test.describe("one at a time", () => {
  test.use({ siteFile: testimonials("single", [by("Ana"), by("Ben", true), by("Cara")]) });

  test("shows them one under another on the canvas, to be edited (#1597)", async () => {
    await expect.poll(names).toEqual(["Ana", "Ben", "Cara"]);
    const boxes = await Promise.all(["Ana", "Ben", "Cara"].map((name) => boxOf(card(name), name)));
    for (const [index, box] of boxes.entries()) {
      const before = boxes[index - 1];
      // Apart, or one's stars touch the name above: the strip's 16 px, at the zoom that fits.
      if (before !== undefined) expect(box.y).toBeGreaterThan(before.y + before.height + 6);
    }
    // As far as the strip has them on the site, whose gap goes by the theme's Spacing.
    const gap = await card("Ben").evaluate((element) => {
      element.ownerDocument.documentElement.style.setProperty("--spacing", "0.275rem");
      const wrapper = element.closest("[data-puck-component]");
      return wrapper === null ? "" : getComputedStyle(wrapper).marginTop;
    });
    expect(Number.parseFloat(gap)).toBeCloseTo(17.6, 1);
  });
});
