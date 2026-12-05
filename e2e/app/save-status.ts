import type { Locator, Page } from "@playwright/test";

/**
 * The title bar's save status: _Saved_, _Saving…_, or that a save failed (1.6). The bar has other
 * statuses (the editor's mode, #1749; the phone preview's), so it's the one that says which
 * (`data-status`).
 */
export function saveStatus(page: Page): Locator {
  return page.getByRole("banner").getByRole("status").and(page.locator("[data-status]"));
}
