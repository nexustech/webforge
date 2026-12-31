import type { Locator, Page } from "@playwright/test";

// Words for Your Pages (5.20): how a test gets to it, and what is where in it.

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

type Box = { x: number; y: number; width: number; height: number };

/** Where `button` is drawn. */
export async function boxOf(button: Locator): Promise<Box> {
  const box = await button.boundingBox();
  if (box === null) throw new Error("The button isn't drawn");
  return box;
}

/** The names of `dialog`'s buttons that are now where another was, at `was`. */
export async function buttonsAt(dialog: Locator, was: Box): Promise<string[]> {
  const names: string[] = [];
  for (const button of await dialog.getByRole("button").all()) {
    const box = await button.boundingBox();
    if (box === null) continue;
    const apart =
      box.x >= was.x + was.width ||
      was.x >= box.x + box.width ||
      box.y >= was.y + was.height ||
      was.y >= box.y + box.height;
    if (!apart) names.push(await button.innerText());
  }
  return names;
}
