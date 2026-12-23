import type { Locator, Page } from "@playwright/test";

/**
 * The row in AI Apps' *Your AI apps* of the app named `name` (#2665): its status, Remove, its own
 * address and, with a site open, Work without asking on this site.
 */
export const aiAppRow = (dialog: Locator | Page, name: string): Locator =>
  dialog
    .getByRole("region", { name: "Your AI apps" })
    .getByRole("listitem")
    .filter({ hasText: name });
