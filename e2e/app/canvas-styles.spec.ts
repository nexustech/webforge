import type { Locator, Page } from "@playwright/test";
import { blogSite } from "./blog-site.js";
import { editor } from "./editor.js";
import { expect, test } from "./test.js";

// The canvas shows the page with the site's own CSS (1.12): Tailwind and daisyUI compiled by the
// export pipeline, injected into the canvas iframe, and nothing from the editor's own styles.

let page: Page;

// The fixture's window (test.ts), its app launched and closed for each test, the canvas waited for.
test.beforeEach(async ({ page: window }) => {
  page = window;
  // An element's, or a section's title: whatever the test's site has.
  await expect(canvas().getByRole("heading").first()).toBeVisible();
});

const canvas = () => editor(page).canvas;
const canvasFrame = () => {
  const frame = page.frames().find((f) => f !== page.mainFrame());
  if (frame === undefined) throw new Error("No canvas iframe");
  return frame;
};

/** The text of the canvas's stylesheets, as its frame holds them now. */
const canvasSheets = () =>
  canvasFrame().evaluate(() =>
    [...document.querySelectorAll("style")].map((style) => style.textContent ?? "").join("\n"),
  );

/**
 * Adds a Hero from the Add panel, and waits until the canvas's sheet has been recompiled for the
 * classes it brought: changed since before the Hero, and holding daisyUI's `.hero` rule, which the
 * starter page's sheet hasn't. The button's own style can't show it: the starter page's buttons put
 * daisyUI's `.btn` in the sheet already, and a Hero with no link draws its button disabled.
 */
async function addRecompiledHero(): Promise<Locator> {
  const before = await canvasSheets();
  await editor(page).addFromPanel("Sections", "Hero");
  const button = canvas().locator(".btn-primary");
  await expect(button).toBeVisible();
  await expect
    .poll(
      async () => {
        const now = await canvasSheets();
        return now !== before && /\.hero\s*\{/.test(now);
      },
      { message: "The canvas's sheet, recompiled for the Hero's .hero rule" },
    )
    .toBe(true);
  return button;
}

test.describe("site CSS on the canvas", () => {
  test("styles the page with the site's Tailwind classes and fonts", async () => {
    const heading = canvas().locator(".site-heading");

    // text-4xl, and md:text-5xl at the Desktop width.
    await expect(heading).toHaveCSS("font-size", "48px");
    await expect(heading).toHaveCSS("font-weight", "700");
    await expect(heading).toHaveCSS("font-family", /Inter/);
    // The font itself loaded, through the main process's webforge-font: scheme (2.2).
    await expect
      .poll(() =>
        canvasFrame().evaluate(async () => {
          await document.fonts.ready;
          return [...document.fonts].some(
            (font) => font.family.replaceAll('"', "") === "Inter" && font.status === "loaded",
          );
        }),
      )
      .toBe(true);
    // The exported <body> classes: daisyUI's base colours.
    await expect(canvas().locator("body")).toHaveClass(/bg-base-100/);
  });

  test("styles a daisyUI button added to the page", async () => {
    const button = await addRecompiledHero();

    // daisyUI's button, styled by the recompiled sheet.
    await expect
      .poll(() => button.evaluate((element) => getComputedStyle(element).backgroundColor))
      .not.toMatch(/^(rgba\(0, 0, 0, 0\)|transparent)$/);
    await expect(button).not.toHaveCSS("border-radius", "0px");
    await expect(button).toHaveCSS("cursor", "pointer");
  });

  test("lets nothing from the editor's own styles into the canvas", async () => {
    // Checked after a recompile too, as when the file shared one app and this test followed the
    // one above.
    await addRecompiledHero();
    const leaks = await canvasFrame().evaluate(() => ({
      linkedStylesheets: document.querySelectorAll('link[rel="stylesheet"]').length,
      editorRules: [...document.querySelectorAll("style")].filter((style) =>
        /\.(?:editor|app|undo-history)__/.test(style.textContent ?? ""),
      ).length,
    }));

    expect(leaks).toEqual({ linkedStylesheets: 0, editorRules: 0 });
  });

  // The site's only post, and nothing else on its pages that brings these classes.
  test.describe("a Blog's posts (#2955)", () => {
    test.use({ siteFile: { name: "Blog", build: blogSite } });

    test("a Latest posts alone on its page looks as it does on the site", async () => {
      const card = canvas().locator(".site-post-card");
      const title = card.getByRole("heading", { name: "Our spring menu" });
      // The theme's level 4 heading.
      await expect(title).toHaveCSS("font-size", "18px");
      await expect(title).toHaveCSS("font-weight", "600");

      // The picture fills its column, cut to 3:2.
      const shape = () =>
        card.locator("img").evaluate((picture) => {
          const { width, height } = picture.getBoundingClientRect();
          const column = picture.closest("li")?.getBoundingClientRect().width ?? Number.NaN;
          return { filled: Math.round(column - width), ratio: Math.round((width / height) * 100) };
        });
      await expect.poll(shape).toEqual({ filled: 0, ratio: 150 });

      const allPosts = canvas().getByRole("link", { name: "All posts" });
      await expect(allPosts).toHaveCSS("text-decoration-line", "underline");
      await expect(allPosts.locator("..")).toHaveCSS("text-align", "center");
    });

    test("a post's tags and Share buttons have their borders", async () => {
      await editor(page).right.getByRole("tab", { name: "Site", exact: true }).click();
      await editor(page)
        .right.getByRole("list", { name: "Pages" })
        .getByRole("button", { name: /^Our spring menu/ })
        .click();

      for (const name of ["Menus", "Facebook"]) {
        const link = canvas().getByRole("link", { name });
        await expect(link).toHaveCSS("border-top-style", "solid");
        await expect(link).toHaveCSS("border-top-width", "1px");
      }
    });
  });

  test.describe("a hover on the canvas (#2572)", () => {
    test.use({
      // About motion itself: with it off, nothing transitions (e2e/README.md).
      launch: { motion: true },
      siteFile: {
        name: "Bakery",
        build: (site) => {
          site.pages[site.homePageId]?.doc.content.push({
            type: "Section",
            props: {
              id: "visit",
              content: [
                // What each test here waits for.
                { type: "Heading", props: { id: "visit-heading", text: "Visit us" } },
                {
                  type: "Button",
                  props: {
                    id: "find-us",
                    label: "Find us",
                    hover: "lift",
                    link: { kind: "url", href: "https://example.com" },
                  },
                },
              ],
            },
          });
        },
      },
    });

    test("transitions what it changes and the button's colours, never everything", async () => {
      await expect(canvas().locator(".btn", { hasText: "Find us" })).toHaveCSS(
        "transition-property",
        "color, background-color, border-color, box-shadow, transform, translate",
      );
    });
  });
});
