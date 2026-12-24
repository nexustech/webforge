import { expect, type Page } from "@playwright/test";
import type { FitFault } from "../fits.js";
import { removeWhenFree } from "../launch.js";

// What dialog-fit's cases and its runner share (#1984): the folders a round made, the
// faults a case found in a section, closing whatever is open over the editor, and leaving no
// tooltip showing between cases.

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

/** Tooltips showing over the editor. */
const tooltips = (page: Page) => page.locator('[role="tooltip"]:visible');

/**
 * Leaves nothing pointed at or focused after a case, so no tooltip it left open covers what the
 * next case clicks (#2639): the pointer on a part of the title bar with no control under it, and
 * the focus on nothing. A case's last click leaves the pointer on its control, and closing it with
 * Escape gives the control the keyboard's focus, which opens its tooltip; that one stays open
 * wherever the pointer goes, and `AppMenu` gives the focus back to it after the next menu's choice.
 * That is a fault a person can meet (#2836), which this hides from the rounds: once it's fixed,
 * a case can check the tooltip closes. The words of a tooltip still showing after that, or
 * undefined.
 */
export async function leaveNothingShowing(page: Page): Promise<string | undefined> {
  const spot = await page.evaluate(() => {
    const bar = document.querySelector('[data-slot="title-bar"]')?.getBoundingClientRect();
    if (bar === undefined) return undefined;
    const y = bar.top + bar.height / 2;
    const middle = bar.left + bar.width / 2;
    for (let step = 0; step < bar.width / 2; step += 4) {
      for (const x of [middle - step, middle + step]) {
        const at = document.elementFromPoint(x, y);
        if (at?.closest("button, a, input, select, textarea, [role], [tabindex]") === null) {
          return { x, y };
        }
      }
    }
    return undefined;
  });
  if (spot !== undefined) await page.mouse.move(spot.x, spot.y);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  try {
    await expect(tooltips(page)).toHaveCount(0, { timeout: 2_000 });
    return undefined;
  } catch {
    return (await tooltips(page).first().textContent())?.trim() || "one with no words";
  }
}
