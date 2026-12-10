import type { Page } from "@playwright/test";
import { editor } from "./editor.js";
import { expect, type SiteFile, test } from "./test.js";

// A Whole screen Hero on the canvas (HH-4): as tall as the part of the page in view, less the
// Header's band, at each device view, and steady. The canvas's frame grows with its page, so a
// height taken from the frame's own window would keep growing.

/**
 * A page opening with a Hero over its picture, under the Header's own band, and a section after;
 * with `bar`, an Announcement bar above the Header (#1489).
 */
const heroSite = (bar: boolean): SiteFile => ({
  name: "Hero",
  build: (site) => {
    // A Header with its own band, as a new site's.
    site.layout.header = [
      ...(bar
        ? [
            {
              type: "AnnouncementBar",
              // Thin, as the Add panel adds it.
              props: {
                id: "bar",
                text: "Closed 24–26 December",
                padding: { top: "none", bottom: "none" },
                contentWidth: "full",
              },
            },
          ]
        : []),
      {
        type: "Header",
        props: {
          id: "header",
          siteName: "Hero",
          bindings: { siteName: "general.name" },
          background: "own",
        },
      },
    ];
    site.layout.footer = [];
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [
      {
        type: "Hero",
        props: { id: "hero", title: "Fresh bread", text: "Baked daily", variant: "background" },
      },
      {
        type: "TextSection",
        props: { id: "story", title: "Our story", text: "<p>Since 1998.</p>" },
      },
    ];
  },
});

/**
 * The Hero's height, the Header's, an Announcement bar's, the window's height the canvas gives,
 * and the page's.
 */
const sizes = (page: Page) => () =>
  editor(page)
    .canvas.locator("body")
    .evaluate((body) => {
      const doc = body.ownerDocument;
      const height = (selector: string) =>
        doc.querySelector(selector)?.getBoundingClientRect().height ?? 0;
      return {
        hero: height(".site-hero"),
        header: height("header.site-header"),
        bar: height("[data-wf-announcement]"),
        window: Number.parseFloat(
          getComputedStyle(doc.documentElement).getPropertyValue("--wf-viewport-h"),
        ),
        page: doc.documentElement.scrollHeight,
      };
    });

/** Sets the Hero's height to Whole screen, once the canvas shows it. */
async function wholeScreen(page: Page) {
  const { canvas, layersRow, right } = editor(page);
  await expect(canvas.locator("h1")).toHaveText("Fresh bread");
  await (await layersRow("Hero")).click();
  await expect(right.getByRole("heading", { name: "Hero", exact: true })).toBeVisible();
  await right.getByRole("tab", { name: "Style" }).click();
  await right.locator('[data-field="height"] select').selectOption("screen");
}

/** Shows the canvas at `device`'s view. */
async function view(page: Page, device: "Desktop" | "Tablet" | "Mobile") {
  const { toolbar } = editor(page);
  await toolbar.getByRole("radio", { name: device }).click();
  await expect(toolbar.getByRole("radio", { name: device })).toHaveAttribute(
    "aria-checked",
    "true",
  );
}

test.describe("a Whole screen Hero under the Header", () => {
  test.use({ siteFile: heroSite(false) });

  test("draws a Whole screen Hero as tall as the canvas shows, less the Header, and steady (HH-4)", async ({
    page,
  }) => {
    await wholeScreen(page);
    const at = sizes(page);
    for (const device of ["Desktop", "Tablet", "Mobile"] as const) {
      await view(page, device);
      // The window less the Header: the two fill the part of the page in view.
      await expect
        .poll(async () => {
          const now = await at();
          return Math.abs(now.hero + now.header - now.window);
        }, device)
        .toBeLessThan(2);
      // And stays so: the page doesn't grow with it.
      const before = await at();
      await editor(page)
        .canvas.locator("body")
        .evaluate(() => new Promise((resolve) => setTimeout(resolve, 600)));
      expect((await at()).page, device).toBe(before.page);
    }
  });
});

test.describe("a Whole screen Hero under an Announcement bar and the Header", () => {
  test.use({ siteFile: heroSite(true) });

  test("leaves an Announcement bar's room above the Header too (#1489)", async ({ page }) => {
    await wholeScreen(page);
    const at = sizes(page);
    for (const device of ["Desktop", "Tablet", "Mobile"] as const) {
      await view(page, device);
      // The bar, the Header and the Hero fill the part of the page in view.
      await expect
        .poll(async () => {
          const now = await at();
          return now.bar > 0 ? Math.abs(now.hero + now.header + now.bar - now.window) : Number.NaN;
        }, device)
        .toBeLessThan(2);
    }
  });
});
