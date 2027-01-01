import type { Locator, Page } from "@playwright/test";

/** A one-page café made from _Start a Site_ with its business described: its words' dialog. */
export async function wordsForOnePage(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /^Start a Site…/ }).click();
  const quickStart = page.getByRole("dialog", { name: "Start a site" });
  await quickStart.getByRole("radio", { name: "Food and drink" }).click();
  await quickStart
    .getByRole("textbox", { name: "Tell us about your business" })
    .fill("A family bakery in Leeds.");
  await quickStart.getByRole("button", { name: "Next" }).click();
  await quickStart.getByRole("button", { name: "Next" }).click();
  await quickStart.getByText("One page", { exact: true }).click();
  await quickStart.getByRole("button", { name: "Create site" }).click();

  return page.getByRole("dialog", { name: "Words for Your Pages" });
}
