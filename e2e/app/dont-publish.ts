import { expect, type Page } from "@playwright/test";
import { LEFT_PANELS } from "./selectors.js";

/**
 * Sets `item` to Don't Publish from its row's eye in Layers (UX-23). The row is found by that eye,
 * whose name is exact: a row's own name runs on past the item's, through its kind, its marks and
 * its buttons, so a pattern from the start of it also takes "Text 2" for "Text" (#1850).
 */
export async function dontPublish(page: Page, item: string): Promise<void> {
  const tree = page
    .getByRole("region", { name: LEFT_PANELS })
    .getByRole("tree", { name: "Layers" });
  const eye = (state: string) =>
    ({ name: `${state} Choose whether ${item} shows…`, exact: true }) as const;
  const row = tree
    .getByRole("treeitem")
    .filter({ has: page.getByRole("button", eye("Shown.")) })
    .first();
  await row.hover();
  await row.getByRole("button", eye("Shown.")).click();
  await page.getByRole("menuitemradio", { name: "Don't Publish" }).click();
  await expect(tree.getByRole("button", eye("Not published."))).toBeVisible();
}
