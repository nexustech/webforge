import { expect, test } from "./test.js";

// The editor's appearance follows the computer's light or dark setting by default (#1169), as it
// changes, without a restart; the computer's setting is Chromium's `prefers-color-scheme`, which
// Playwright emulates. Each test's app is the fixture's (test.ts), launched for someone with the
// appearance its group sets, as a new install has it.

test.describe(() => {
  test.use({ launch: { theme: "system" } });

  test("follows the computer's light or dark setting as it changes (#1169)", async ({ page }) => {
    const html = page.locator("html");

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).toHaveAttribute("data-theme", "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).toHaveAttribute("data-theme", "light");
  });
});

test.describe(() => {
  test.use({ launch: { theme: "dark" } });

  test("keeps Dark, chosen before, whatever the computer's setting (#1169)", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });
});
