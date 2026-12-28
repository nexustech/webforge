import type { Page } from "@playwright/test";
import { boxOf } from "./exported-site.js";
import { CALL_LABEL, CALLS, CONSENT, HERO_SIGN_UP_SITE, SIGN_UPS } from "./sites/hero-sign-up.js";
import { expect, openSite, pageSection, test } from "./test.js";

// A Hero's email sign-up (#1637) on an exported site, opened from disk: in every layout its email
// box and button fit the page, side by side where there's room, and nothing is asked of the
// person's service until a visitor sends it.

const open = (page: Page) => openSite(page, HERO_SIGN_UP_SITE, "index.html");

for (const [width, height] of [
  [375, 812],
  [768, 1024],
  [960, 600],
  [1024, 768],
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
    for (const [title, props] of Object.entries(SIGN_UPS)) {
      const section = pageSection(page, title);
      const form = await boxOf(section.getByRole("form"));
      const email = await boxOf(section.getByLabel("Email address"));
      const button = await boxOf(section.getByRole("button"));
      expect(email.width, title).toBeGreaterThanOrEqual(180);
      for (const part of [email, button]) {
        expect(part.x, title).toBeGreaterThanOrEqual(form.x - 1);
        expect(part.x + part.width, title).toBeLessThanOrEqual(form.x + form.width + 1);
      }
      // Stacked on a phone; beside each other on a computer, but where a name is asked for too.
      if (width === 375) expect(button.y, title).toBeGreaterThan(email.y + email.height);
      if (width === 1366 && !("askName" in props)) {
        expect(button.y + button.height, title).toBeCloseTo(email.y + email.height, 0);
      }
    }
  });
}

test("centres a centred Hero's button where it has a line of its own", async ({ page }) => {
  // Where a filled half is narrowest beside its image.
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page);
  for (const title of ["Centred in a filled half", "Centred with a long button"]) {
    const section = pageSection(page, title);
    const form = await boxOf(section.getByRole("form"));
    const email = await boxOf(section.getByLabel("Email address"));
    const button = await boxOf(section.getByRole("button"));
    expect(button.y, title).toBeGreaterThan(email.y + email.height);
    expect(button.x + button.width / 2, title).toBeCloseTo(form.x + form.width / 2, 0);
  }
});

test("a note leaves a Call to action's button as wide as it was", async ({ page }) => {
  for (const width of [768, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    await open(page);
    const [without, withNote] = await Promise.all(
      Object.keys(CALLS).map((title) =>
        boxOf(pageSection(page, title).getByRole("link", { name: CALL_LABEL })),
      ),
    );
    expect(withNote?.width, `${width}`).toBeCloseTo(without?.width ?? 0, 0);
  }
});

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
