import type { Locator, Page } from "@playwright/test";
import { editor } from "./editor.js";
import type { WebforgeApp } from "./launch.js";
import { chooseFromMenu } from "./menus.js";
import { answerQuestion } from "./questions.js";
import { expect, test } from "./test.js";

// A dialog with changes (#1439, MVP §7 item 66): a click outside leaves it open; Esc and its X
// ask "Discard your changes?", Keep Editing first; with nothing changed, all three close it at once.

// The fixture's app (test.ts), its canvas waited for up to its 30 s (5 s wasn't enough once on
// Windows, #1674), and then the page's heading.
test.beforeEach(async ({ page }) => {
  await expect(editor(page).canvas.locator("h1")).toBeVisible();
});

const question = (page: Page) => page.getByRole("alertdialog", { name: "Discard your changes?" });

/** A click on the dimmed area, in the window's bottom left corner, clear of every dialog. */
async function clickOutside(page: Page) {
  const size = page.viewportSize() ?? { width: 1280, height: 800 };
  // Once the menu it was opened from has gone: until then a click outside is the menu's.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.mouse.click(8, size.height - 8);
}

/** One dialog to try: how to open it, and how to change something in it. */
type Case = {
  readonly name: string;
  readonly open: (app: WebforgeApp, page: Page) => Promise<Locator>;
  readonly change: (dialog: Locator) => Promise<void>;
};

const CASES: readonly Case[] = [
  {
    name: "Start a Site",
    open: async (app, page) => {
      await chooseFromMenu(app, page, "File", "Start a Site…");
      return page.getByRole("dialog", { name: "Start a site" });
    },
    change: (dialog) =>
      dialog.getByRole("textbox", { name: "Business or site name" }).fill("Rosa's Bakery"),
  },
  {
    name: "Settings",
    // On the site's own section, where its name is.
    open: async (app, page) => {
      await chooseFromMenu(app, page, "Site", "Site Settings…");
      return page.getByRole("dialog", { name: "Settings", exact: true });
    },
    change: (dialog) => dialog.getByRole("textbox", { name: "Site name" }).fill("Rosa's Bakery"),
  },
  {
    name: "Page Settings",
    open: async (_app, page) => {
      const panel = editor(page).right;
      await panel.getByRole("tab", { name: "Site", exact: true }).click();
      await panel
        .getByRole("list", { name: "Pages" })
        .getByRole("button", { name: /^Actions for / })
        .first()
        .click();
      await page.getByRole("menuitem", { name: "Page Settings…" }).click();
      return page.getByRole("dialog", { name: /^Settings for / });
    },
    // The Home page's: its file name is fixed, its title isn't.
    change: (dialog) => dialog.getByRole("textbox", { name: "Title" }).fill("Welcome"),
  },
];

for (const each of CASES) {
  test.describe(each.name, () => {
    // Quarantined on macOS (#2855): these four never got past their set-up once, one after the
    // other. Start a Site's two passed in that run, so they stay on.
    test.fixme(
      process.platform === "darwin" && each.name !== "Start a Site",
      "#2855: the app's canvas never came on macOS",
    );

    test("closes at once with nothing changed: from a click outside, Esc and its X", async ({
      app,
      page,
    }) => {
      let dialog = await each.open(app, page);
      await expect(dialog).toBeVisible();
      await clickOutside(page);
      await expect(dialog).toHaveCount(0);

      dialog = await each.open(app, page);
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      dialog = await each.open(app, page);
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(question(page)).toHaveCount(0);
    });

    test("with a change, stays open on a click outside, and asks on Esc and its X", async ({
      app,
      page,
    }) => {
      const dialog = await each.open(app, page);
      await expect(dialog).toBeVisible();
      await each.change(dialog);

      await clickOutside(page);
      await expect(dialog).toBeVisible();
      await expect(question(page)).toHaveCount(0);

      await page.keyboard.press("Escape");
      await expect(question(page)).toBeVisible();
      await expect(question(page).getByRole("button", { name: "Keep Editing" })).toBeFocused();
      await answerQuestion(question(page), "Keep Editing", "The question to discard the changes");
      await expect(dialog).toBeVisible();

      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await answerQuestion(question(page), "Discard", "The question to discard the changes");
      await expect(dialog).toHaveCount(0);
    });
  });
}
