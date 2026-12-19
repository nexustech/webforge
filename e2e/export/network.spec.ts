import type { Page } from "@playwright/test";
import { serveSite } from "./served-site.js";
import { FIXTURE_SITE } from "./sites/fixture.js";
import { expect, openSite, test } from "./test.js";

// Every export test blocks what would leave the computer, and fails if a page asked for any it
// didn't take (`outsideRequests`, export/test.ts; #1983). These check the block itself, so that
// a spec relying on it can't pass with it gone.

const OUTSIDE = "https://example.com/";

/** Asks for an address outside the computer from the page, as a site's script could. */
async function askOutside(page: Page): Promise<void> {
  await page.evaluate(
    (url) =>
      fetch(url, { mode: "no-cors" }).then(
        () => undefined,
        () => undefined,
      ),
    OUTSIDE,
  );
}

test.describe("a request not taken", () => {
  // Never run again: a retry fails at once (only a refused request to the site is retried, #1892),
  // which test.fail() would count as this test's failure, and a block that let the request through
  // would pass as flaky.
  test.describe.configure({ retries: 0 });

  test("fails a test whose page asked for an address outside the computer", async ({ page }) => {
    // Nothing here fails but the block: without it, or with the request let through, this passes,
    // which test.fail() reports as a failure.
    test.fail();
    await openSite(page, FIXTURE_SITE, "index.html");
    await askOutside(page);
  });
});

test("blocks a request it was asked for, which the test takes", async ({
  page,
  outsideRequests,
}) => {
  await openSite(page, FIXTURE_SITE, "index.html");
  expect(outsideRequests.seen()).toEqual([]);

  await askOutside(page);

  expect(outsideRequests.take()).toEqual([{ url: OUTSIDE, method: "GET" }]);
  expect(outsideRequests.seen()).toEqual([]);
});

test("lets a served site's own requests through, and blocks any other", async ({
  page,
  outsideRequests,
}) => {
  const site = await serveSite(FIXTURE_SITE.dir);
  try {
    const response = await page.goto(`${site.origin}/index.html`);
    expect(response?.status()).toBe(200);
    // Its stylesheet came from the server too.
    await expect.poll(() => page.evaluate(() => document.styleSheets.length)).toBeGreaterThan(0);
    expect(outsideRequests.seen()).toEqual([]);

    await askOutside(page);

    expect(outsideRequests.take()).toEqual([{ url: OUTSIDE, method: "GET" }]);
  } finally {
    await site.close();
  }
});
