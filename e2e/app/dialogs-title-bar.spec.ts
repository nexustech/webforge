import type { Locator, Page } from "@playwright/test";
import { UNTIL_SAVED } from "./budget.js";
import { chooseFromMenu } from "./menus.js";
import { expect, test } from "./test.js";

// Theme Studio's X closes Theme Studio, not the app (#1411). Windows draws its own minimise,
// maximise and close buttons over the title bar, above everything the page draws: Theme Studio,
// which filled the window but for a margin, had its X under the window's, which closed the app.
// That every dialog starts below the title bar, at full size, in a narrow window and at 150%, is
// dialog-fit.spec.ts's to check (#1433).

const studio = (page: Page) => page.getByRole("dialog", { name: "Theme Studio" });
/** A dialog's own X, in its top-right corner: the last of its children. */
const cornerClose = (dialog: Locator) => dialog.locator(':scope > button[aria-label="Close"]');

test("Theme Studio's X closes Theme Studio, not the app, with nothing to ask (#1411, M1)", async ({
  app,
  page,
}) => {
  await chooseFromMenu(app, page, "Site", "Theme Studio…");
  await studio(page).getByRole("tab", { name: "Sections and elements" }).click();
  await studio(page)
    .getByRole("combobox", { name: "Section or element to style" })
    .selectOption({ value: "Features" });
  await studio(page)
    .locator('[data-field="lookBackground"]')
    .getByRole("radio", { name: "Accent", exact: true })
    .click();

  // Applied at once (M1): the X closes straight away, asking nothing. The window, and the site in
  // it, stay open.
  await cornerClose(studio(page)).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(studio(page)).toHaveCount(0, UNTIL_SAVED);
  await expect(page.getByRole("banner")).toBeVisible();
  expect(page.isClosed()).toBe(false);
});
