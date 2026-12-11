import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { UNTIL_SAVED } from "./budget.js";
import { clickOnCanvas } from "./canvas-click.js";
import { expectGone } from "./gone.js";
import { launchDesktopApp, waitForCanvas } from "./launch.js";
import { chooseFromMenu } from "./menus.js";

// Pages panel (1.18, F-ED-13, D5): adding a page shows it on the canvas; deleting one asks first,
// and undo brings it back.

const STARTER_HEADING = "Welcome to our business";

let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  app = await launchDesktopApp();
  page = await app.firstWindow();
  // Undo History is the left column's second tab, after Add.
  await page
    .getByRole("region", { name: "Left panels" })
    .getByRole("tab", { name: "Undo History" })
    .click();
  // The canvas shown, its cover gone, before anything is clicked on it (#2340): a click while the
  // cover is up lands on the cover. Not counted against the test (#1582).
  await waitForCanvas(page);
  await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);
  // Pages is the Site tab, after Edit, in the right column (ADR 0008).
  await page
    .getByRole("region", { name: "Right panels" })
    .getByRole("tab", { name: "Site" })
    .click();
});

test.afterEach(async () => {
  await app.close();
});

const canvas = () => page.frameLocator(".editor__canvas iframe");
const pages = () => page.getByRole("list", { name: "Pages" });
const pageButton = (name: string) => pages().getByRole("button", { name: new RegExp(`^${name}`) });

test.describe("Pages panel", () => {
  test("types straight into a dialog opened from a page's menu", async () => {
    // Typed, not filled: fill() focuses the field itself, which hid the menu taking the focus back
    // as it closed.
    await pages().getByRole("button", { name: "Actions for “My site”" }).click();
    await page.getByRole("menuitem", { name: "Rename…" }).click();
    const field = page.getByRole("dialog").getByRole("textbox", { name: "Page name" });
    await expect(field).toBeFocused();
    await page.keyboard.type("Start");
    await page.keyboard.press("Enter");
    await expect(pageButton("Start")).toBeVisible();

    await pages().getByRole("button", { name: "Actions for “Start”" }).click();
    await page.getByRole("menuitem", { name: "Page Settings…" }).click();
    const settings = page.getByRole("dialog", { name: "Settings for “Start”" });
    await expect(settings.getByRole("textbox").first()).toBeFocused();
  });

  test("shows a page's actions with the pointer away, and opens them on a right-click or Shift+F10 (#1446)", async () => {
    // The pointer away from the panel: the button is still there to see, at 3:1 or more.
    await page.mouse.move(0, 0);
    const actions = pages().getByRole("button", { name: "Actions for “My site”" });
    await expect(actions).toBeVisible();
    expect(await actions.evaluate((button) => getComputedStyle(button).opacity)).toBe("1");

    // A right-click on the row: the same menu, and Rename… types straight into its dialog.
    await pageButton("My site").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Rename…" }).click();
    const field = page.getByRole("dialog").getByRole("textbox", { name: "Page name" });
    await expect(field).toBeFocused();
    await page.keyboard.type("Start");
    await page.keyboard.press("Enter");
    await expect(pageButton("Start")).toBeVisible();

    // From the keyboard, on the focused row; Escape gives the row its focus back.
    await pageButton("Start").focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu", { name: "Actions for “Start”" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(pageButton("Start")).toBeFocused();
  });

  test("adds a page, deletes it after confirming, and undo brings it back", async () => {
    await page.getByRole("button", { name: "Add Page" }).click();
    await page.getByRole("menuitem", { name: "Blank Page…" }).click();
    const field = page.getByRole("textbox", { name: "Page name" });
    await field.fill("About us");
    // Simple mode names no file: it follows the page's name (UI rules §8.3, #1738).
    await expect(page.getByRole("dialog").getByText(/File name/)).toHaveCount(0);
    await page.getByRole("dialog").getByRole("button", { name: "Add Page" }).click();

    // The new, empty page is shown.
    await expect(pageButton("About us")).toHaveAttribute("aria-current", "page");
    await expect(canvas().locator("h1")).toHaveCount(0);

    await pages().getByRole("button", { name: "Actions for “About us”" }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete page “About us”?" });
    // Ready once it has put the focus on Cancel, as it does on opening: a press sooner was lost
    // once, on Windows CI, leaving it open (#2216).
    await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
    await confirm.getByRole("button", { name: "Delete Page" }).click();
    // Closed first: while it's open, the window behind it is hidden from the accessibility tree,
    // so the page's button would count as gone whether or not it is (#2216).
    await expectGone(confirm, "The confirmation “Delete page “About us”?”");

    await expect(pageButton("About us")).toHaveCount(0, UNTIL_SAVED);
    await expect(canvas().locator("h1")).toHaveText(STARTER_HEADING);

    await page.getByRole("banner").getByRole("button", { name: "Undo", exact: true }).click();
    await expect(pageButton("About us")).toHaveAttribute("aria-current", "page");
    await expect(canvas().locator("h1")).toHaveCount(0);
  });

  test("offers a blank page's first section on the canvas, which adds one at the top (#1012)", async () => {
    await page.getByRole("button", { name: "Add Page" }).click();
    await page.getByRole("menuitem", { name: "Blank Page…" }).click();
    await page.getByRole("textbox", { name: "Page name" }).fill("About us");
    await page.getByRole("dialog").getByRole("button", { name: "Add Page" }).click();
    await expect(pageButton("About us")).toHaveAttribute("aria-current", "page");

    // Where its sections would go, between the Header and the Footer.
    const first = canvas().getByRole("button", { name: "Add Your First Section…" });
    await clickOnCanvas(first);
    const left = page.getByRole("region", { name: "Left panels" });
    await expect(left.getByText("Choose a section to add at the top of the page.")).toBeVisible();
    await left.getByRole("button", { name: "Text", exact: true }).click();

    await expect(first).toHaveCount(0);
    await expect(canvas().getByText("Our story")).toBeVisible();
  });

  test("shows another page when it is clicked, and “Page not found” can't be deleted", async () => {
    await pageButton("Page not found").click();
    await expect(pageButton("Page not found")).toHaveAttribute("aria-current", "page");
    // A new site's "Page not found" page starts with a message (F-ED-20).
    await expect(canvas().locator("h1")).toHaveText("Sorry, this page doesn't exist");

    await pages().getByRole("button", { name: "Actions for “Page not found”" }).click();
    await expect(page.getByRole("menuitem", { name: "Rename…" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Delete…" })).toHaveCount(0);
  });

  test("changes a page's settings as one undo step (F-SET-2)", async () => {
    // Its file is Advanced mode's to set (#1738).
    await chooseFromMenu(app, page, "View", "Use Advanced Mode");
    await page.getByRole("button", { name: "Add Page" }).click();
    await page.getByRole("menuitem", { name: "Blank Page…" }).click();
    await page.getByRole("textbox", { name: "Page name" }).fill("About us");
    await page.getByRole("dialog").getByRole("button", { name: "Add Page" }).click();

    await pages().getByRole("button", { name: "Actions for “About us”" }).click();
    await page.getByRole("menuitem", { name: "Page Settings…" }).click();
    const dialog = page.getByRole("dialog", { name: "Settings for “About us”" });
    await dialog.getByRole("textbox", { name: "File name" }).fill("our story");
    await expect(dialog.getByText("File name: our-story.html")).toBeVisible();
    await dialog.getByRole("checkbox", { name: "Hide the Footer on this page" }).check();
    // Its tabs (#1443), from the keyboard: the arrow keys choose one, then Tab goes to its panel
    // and on to its first field.
    await dialog.getByRole("tab", { name: "General" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByRole("tab", { name: "Search engines" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("tabpanel", { name: "Search engines" })).toBeFocused();
    await page.keyboard.press("Tab");
    const description = dialog.getByRole("textbox", { name: "Description" });
    await expect(description).toBeFocused();
    await description.fill("How we started");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);

    const history = page.getByRole("list", { name: "Undo History" });
    await expect(history.getByRole("button", { name: "Changed page settings" })).toHaveAttribute(
      "aria-current",
      "step",
    );

    await pages().getByRole("button", { name: "Actions for “About us”" }).click();
    await page.getByRole("menuitem", { name: "Page Settings…" }).click();
    await expect(dialog.getByRole("textbox", { name: "File name" })).toHaveValue("our-story");
    await expect(
      dialog.getByRole("checkbox", { name: "Hide the Footer on this page" }),
    ).toBeChecked();
    await dialog.getByRole("tab", { name: "Search engines" }).click();
    await expect(dialog.getByRole("textbox", { name: "Description" })).toHaveValue(
      "How we started",
    );
  });
});
