import type { Locator } from "@playwright/test";

/**
 * Gives `target` the focus as Tab reaching it would, wherever it is in the tab order: shown as
 * focused (`:focus-visible`), and with a Tab heard just before, so its tooltip opens (#2836).
 * Playwright's own `focus()` is the app moving the focus, which opens none.
 */
export function focusByKey(target: Locator): Promise<void> {
  return target.evaluate((element) => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
    (element as HTMLElement).focus({ focusVisible: true } as FocusOptions);
  });
}
