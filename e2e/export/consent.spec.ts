import AxeBuilder from "@axe-core/playwright";
import { THEMED_SITE } from "./sites/themed.js";
import { expect, openSite, test } from "./test.js";

// Google Analytics' consent banner (3.8, B4, B7) on the themed export (sites/themed.ts), opened
// from disk with the network blocked (`outsideRequests`, export/test.ts): the banner asks, nothing
// reaches Google before or after (a page from disk is never counted), and Accept all loads the
// page's video.

/** Where the page's embeds come from, which Accept all loads: its video's player and its map. */
const EMBEDS = ["https://www.youtube-nocookie.com", "https://www.google.com"];

/** A request for one of the page's embeds. */
const embed = ({ url }: { readonly url: string }) => EMBEDS.includes(new URL(url).origin);

test("asks before counting, never counts from disk, and Accept all loads the embeds (3.8)", async ({
  page,
  outsideRequests,
}) => {
  await openSite(page, THEMED_SITE, "about.html");
  const banner = page.getByRole("region", { name: "Cookies" });

  await expect(banner).toBeVisible();
  await expect(banner).toContainText("We'd like to use cookies to count visits");
  // In the theme's colours, readable and reachable (axe).
  const results = await new AxeBuilder({ page }).include("[data-wf-consent]").analyze();
  expect(results.violations).toEqual([]);
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(outsideRequests.seen()).toEqual([]);

  await banner.getByRole("button", { name: "Accept all" }).click();

  await expect(banner).toBeHidden();
  // The video loads, though the visitor never pressed its own button.
  await expect(page.locator(".site-video iframe")).toHaveAttribute(
    "src",
    "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ",
  );
  // Opened from disk, Google's script never loads, even with consent.
  await expect(page.locator('script[src*="googletagmanager"]')).toHaveCount(0);
  // The embeds may ask for their players, once in view; nothing else leaves, none to Google.
  outsideRequests.allow(embed);
  expect(outsideRequests.seen()).toEqual([]);
});

test("Decline hides the banner and loads nothing (3.8)", async ({ page, outsideRequests }) => {
  await openSite(page, THEMED_SITE, "about.html");
  const banner = page.getByRole("region", { name: "Cookies" });

  await banner.getByRole("button", { name: "Decline" }).click();

  await expect(banner).toBeHidden();
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(outsideRequests.seen()).toEqual([]);
});
