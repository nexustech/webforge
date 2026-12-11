import { editor } from "./editor.js";
import { RIGHT_PANELS } from "./selectors.js";
import { expect, test } from "./test.js";

// Find and Replace (6.2): Ctrl+F opens its panel in the bottom drawer with the cursor in Find; a
// match selects its element; Replace All changes every match as one undo step.

// The fixture's window (test.ts), its app launched and closed for each test, the canvas waited for.
test("finds text on the page from Ctrl+F, selects it, and replaces it all as one step", async ({
  page,
}) => {
  const drawer = () => editor(page).drawer;
  const canvas = () => editor(page).canvas;
  await page.keyboard.press("ControlOrMeta+F");

  const find = drawer().getByRole("searchbox", { name: "Find" });
  await expect(find).toBeFocused();
  // The starter page: "Tell visitors what you do and why they will love it."
  await find.fill("visitors");
  await expect(drawer().getByRole("status")).toHaveText("1 match in 1 place");

  await drawer()
    .getByRole("button", { name: /^Text · Text: Tell visitors/ })
    .click();
  const panel = page.getByRole("region", { name: RIGHT_PANELS });
  await expect(panel.getByRole("heading", { name: "Text", exact: true })).toBeVisible();

  await drawer().getByRole("textbox", { name: "Replace with" }).fill("customers");
  await drawer().getByRole("button", { name: "Replace All" }).click();

  await expect(drawer().getByRole("status")).toHaveText("Nothing found.");
  await expect(canvas().getByText("Tell customers what you do")).toBeVisible();

  await page.keyboard.press("ControlOrMeta+Z");
  await expect(canvas().getByText("Tell visitors what you do")).toBeVisible();
});
