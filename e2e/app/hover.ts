import { expect, type Locator, type Page } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import { OPEN_WAIT, TRY_WAIT } from "./budget.js";

/**
 * Points at `target` until `shown` (its tooltip or hover card) is visible, as a person moves the
 * pointer off and back on when nothing came up. A tooltip or card opens on the pointer moving onto
 * its trigger: a trigger drawn afresh under a still pointer, as a busy computer can leave it after
 * the window opens, never hears that move, and the card never came up (#1147). Each attempt waits
 * for the card, not for a time. The pointer comes off onto `off`, a part of the window that opens
 * nothing like `shown` itself.
 */
export async function hoverUntilShown(
  target: Locator,
  shown: Locator,
  off: Locator,
): Promise<void> {
  await expect(async () => {
    await off.hover({ position: { x: 20, y: 40 } });
    await target.hover();
    await expect(shown).toBeVisible({ timeout: TRY_WAIT });
  }).toPass({ timeout: 45_000 });
}

/**
 * Moves the pointer about `spot`, which `shown` (an open tooltip) doesn't cover, until it closes, as
 * a hand does. Radix closes a tooltip on a move that comes after React has drawn the pointer's
 * leaving, so on a busy computer two moves made at once can both come too early, and it stays until
 * the next (#3025: with the window slowed six times, 16 times of 16).
 */
export async function moveOffUntilGone(
  page: Page,
  shown: Locator,
  spot: { readonly x: number; readonly y: number },
): Promise<void> {
  let aside = 0;
  await expect(async () => {
    aside = aside === 0 ? 20 : 0;
    await page.mouse.move(spot.x - aside, spot.y + aside);
    await expect(shown).toHaveCount(0, {
      timeout: shortLimit(500, "one move of several: the next one closes it"),
    });
  }).toPass({ timeout: OPEN_WAIT });
}
