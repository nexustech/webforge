import { expect, type Page } from "@playwright/test";

/**
 * Sets `item` to Don't Publish from its row's eye in Layers (UX-23). Its row starts with its name,
 * or with *On every page* for a shared Header or Footer.
 */
export async function dontPublish(page: Page, item: string): Promise<void> {
  const tree = page
    .getByRole("region", { name: "Left panels" })
    .getByRole("tree", { name: "Layers" });
  await tree
    .getByRole("treeitem", { name: new RegExp(`^(On every page )?${item}`) })
    .first()
    .hover();
  await tree.getByRole("button", { name: `Shown. Choose whether ${item} shows…` }).click();
  await page.getByRole("menuitemradio", { name: "Don't Publish" }).click();
  await expect(
    tree.getByRole("button", { name: `Not published. Choose whether ${item} shows…` }),
  ).toBeVisible();
}
