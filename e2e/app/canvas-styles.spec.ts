import type { Page } from "@playwright/test";
import { editor } from "./editor.js";
import { LEFT_PANELS } from "./selectors.js";
import { expect, test } from "./test.js";

// The canvas shows the page with the site's own CSS (1.12): Tailwind and daisyUI compiled by the
// export pipeline, injected into the canvas iframe, and nothing from the editor's own styles.

let page: Page;

// The fixture's window (test.ts), its app launched and closed for each test, the canvas waited for.
test.beforeEach(async ({ page: window }) => {
  page = window;
  await expect(canvas().locator(".site-heading")).toBeVisible();
});

const canvas = () => editor(page).canvas;
const canvasFrame = () => {
  const frame = page.frames().find((f) => f !== page.mainFrame());
  if (frame === undefined) throw new Error("No canvas iframe");
  return frame;
};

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
    await page
      .getByRole("region", { name: LEFT_PANELS })
      .getByRole("button", { name: "Hero", exact: true })
      .click();
    const button = canvas().locator(".btn-primary");
    await expect(button).toBeVisible();

    // Recompiled for the classes the Hero brought: daisyUI's button, in the theme's primary colour.
    await expect
      .poll(() => button.evaluate((element) => getComputedStyle(element).backgroundColor))
      .not.toMatch(/^(rgba\(0, 0, 0, 0\)|transparent)$/);
    await expect(button).not.toHaveCSS("border-radius", "0px");
    await expect(button).toHaveCSS("cursor", "pointer");
  });

  test("lets nothing from the editor's own styles into the canvas", async () => {
    // Checked after a recompile too, as when the file shared one app and this test followed the
    // one above: a Hero added, and its daisyUI button styled by the recompiled sheet.
    await page
      .getByRole("region", { name: LEFT_PANELS })
      .getByRole("button", { name: "Hero", exact: true })
      .click();
    await expect(canvas().locator(".btn-primary")).toHaveCSS("cursor", "pointer");
    const leaks = await canvasFrame().evaluate(() => ({
      linkedStylesheets: document.querySelectorAll('link[rel="stylesheet"]').length,
      editorRules: [...document.querySelectorAll("style")].filter((style) =>
        /\.(?:editor|app|undo-history)__/.test(style.textContent ?? ""),
      ).length,
    }));

    expect(leaks).toEqual({ linkedStylesheets: 0, editorRules: 0 });
  });
});
