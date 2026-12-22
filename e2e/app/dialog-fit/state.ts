import { expect, type Page } from "@playwright/test";
import type { FitFault } from "../fits.js";
import { removeWhenFree } from "../launch.js";

// What dialog-fit's cases and its runner share (#1984): the folders a round made, the
// faults a case found in a section, and closing whatever is open over the editor.

/** The faults Settings' sections showed, kept by its change for its case to report. */
export const sectionFaults = new WeakMap<Page, FitFault[]>();

/** Folders a round made, removed once it's done. */
export const folders: string[] = [];

/**
 * Removes the folders the file's tests made, from the `afterAll` of each round's file
 * (`fitRound`) and of the checks' spec: each can run on its own, in whichever CI group has it
 * (#1984, #2739). Not awaited: it retries for as long as the app's files stay locked, past the
 * hook's timeout.
 */
export function removeFolders(): void {
  for (const folder of folders.splice(0)) void removeWhenFree(folder);
}

/** What's open over the editor: dialogs, alert dialogs and menus. */
const overlays = (page: Page) =>
  page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible, [role="menu"]:visible');

/**
 * Closes whatever a case left open: Escape, or Discard where a dialog with changes asks first
 * (#1439).
 * Whether everything closed.
 */
export async function closeAll(page: Page): Promise<boolean> {
  for (let tries = 0; tries < 5; tries++) {
    if ((await overlays(page).count()) === 0) return true;
    const discard = page.getByRole("alertdialog").getByRole("button", { name: /^Discard/ });
    if (await discard.isVisible()) await discard.click();
    else await page.keyboard.press("Escape");
    await expect(overlays(page))
      .toHaveCount(0, { timeout: 1_500 })
      .catch(() => undefined);
  }
  return (await overlays(page).count()) === 0;
}
