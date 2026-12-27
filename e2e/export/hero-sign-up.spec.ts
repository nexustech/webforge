import type { Page } from "@playwright/test";
import { CONSENT, HERO_SIGN_UP_SITE, SIGN_UPS } from "./sites/hero-sign-up.js";
import { expect, openSite, pageSection, test } from "./test.js";

// A Hero's email sign-up (#1637) on an exported site, opened from disk: in every layout its email
// box and button fit the page, side by side where there's room, and nothing is asked of the
// person's service until a visitor sends it.

const open = (page: Page) => openSite(page, HERO_SIGN_UP_SITE, "index.html");

for (const [width, height] of [
  [375, 812],
  [768, 1024],
  [960, 600],
  [1366, 768],
] as const) {
  test(`fits every layout at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);

    expect(
      await page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement;
        return scrollWidth - clientWidth;
      }),
    ).toBe(0);
    for (const title of Object.keys(SIGN_UPS)) {
      const section = pageSection(page, title);
      const form = await section.getByRole("form").boundingBox();
      const email = await section.getByLabel("Email address").boundingBox();
      const button = await section.getByRole("button").boundingBox();
      if (form === null || email === null || button === null) throw new Error(`No form: ${title}`);
      expect(email.width, title).toBeGreaterThanOrEqual(180);
      for (const part of [email, button]) {
        expect(part.x, title).toBeGreaterThanOrEqual(form.x - 1);
        expect(part.x + part.width, title).toBeLessThanOrEqual(form.x + form.width + 1);
      }
      // Stacked on a phone; beside each other on a computer, but where a name is asked for too.
      if (width === 375) expect(button.y, title).toBeGreaterThan(email.y + email.height);
      if (width === 1366 && title !== "Beside a filled half") {
        expect(button.y + button.height, title).toBeCloseTo(email.y + email.height, 0);
      }
    }
  });
}

test("posts the address to the person's own service, and only once it's sent", async ({
  page,
  outsideRequests,
}) => {
  await open(page);
  const section = pageSection(page, "Text only");
  const button = section.getByRole("button", { name: "Sign up" });
  await expect(button).toHaveAccessibleDescription(CONSENT);
  await section.getByLabel("Email address").fill("sam@example.com");
  expect(outsideRequests.seen()).toEqual([]);

  const sent = page.waitForRequest("https://signups.example/join");
  await button.click();
  const request = await sent;
  expect(request.method()).toBe("POST");
  expect(new URLSearchParams(request.postData() ?? "").get("EMAIL")).toBe("sam@example.com");
  await expect
    .poll(() => outsideRequests.take(({ url }) => url === "https://signups.example/join").length)
    .toBeGreaterThan(0);
});
