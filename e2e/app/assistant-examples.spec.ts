import { editor } from "./editor.js";
import { chooseFromMenu } from "./menus.js";
import { expect, test } from "./test.js";

// Things You Can Ask (5.21, OL-8): example requests for the assistant, from Help and from the
// Assistant panel. Try It shows the panel with the example kept for the box: here, as the app
// starts with no AI service set up, behind the panel's own setup.

test("opens from Help, finds an example, and tries it in the Assistant panel", async ({
  app,
  page,
}) => {
  await chooseFromMenu(app, page, "Help", "Things You Can Ask the Assistant…");
  const dialog = page.getByRole("dialog", { name: "Things You Can Ask" });
  await expect(dialog.getByRole("region", { name: "Search engines" })).toBeVisible();

  await dialog.getByRole("searchbox", { name: "Search the examples" }).fill("corners");
  await expect(dialog.getByRole("region")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Try “Make the corners rounder.”" }).click();

  await expect(dialog).toHaveCount(0);
  const left = editor(page).left;
  await expect(left.getByRole("tab", { name: "Assistant" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Not set up yet: the panel asks for that first.
  await expect(left.getByRole("button", { name: "Set Up the Assistant…" })).toBeVisible();
});
