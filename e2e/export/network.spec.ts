import type { Page } from "@playwright/test";
import { SERVED_GREETING, serveSite } from "./served-site.js";
import { FIXTURE_SITE } from "./sites/fixture.js";
import { expect, openSite, test } from "./test.js";

// Every export test blocks what would leave the computer, and fails if a page asked for any it
// didn't take (`outsideRequests`, export/test.ts; #1983). These check the block itself, so that
// a spec relying on it can't pass with it gone.

const OUTSIDE = "https://example.com/";

/** A WebSocket outside the computer, at a name that never resolves (RFC 2606): it ends at once. */
const OUTSIDE_SOCKET = "wss://outside.invalid/";

/** Asks for `url`, outside the computer by default, from the page, as a site's script could. */
async function askOutside(page: Page, url = OUTSIDE): Promise<void> {
  await page.evaluate(
    (url) =>
      fetch(url, { mode: "no-cors" }).then(
        () => undefined,
        () => undefined,
      ),
    url,
  );
}

/**
 * Opens a WebSocket to `url` from the page, as a site's script could, and says how it ended: with
 * the served site's greeting ({@link SERVED_GREETING}), or `closed` with none.
 */
async function openSocket(page: Page, url: string): Promise<string> {
  return page.evaluate(
    (url) =>
      new Promise<string>((resolve) => {
        const socket = new WebSocket(url);
        socket.addEventListener("message", ({ data }) => {
          resolve(String(data));
          socket.close();
        });
        socket.addEventListener("close", () => resolve("closed"));
      }),
    url,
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

  test("fails a test whose page opened a WebSocket outside the computer", async ({ page }) => {
    // As above: only the block fails this, once the socket has ended.
    test.fail();
    await openSite(page, FIXTURE_SITE, "index.html");
    await openSocket(page, OUTSIDE_SOCKET);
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
    await expect
      .poll(() =>
        page.evaluate(
          (origin) =>
            [...document.styleSheets].some((sheet) => sheet.href?.startsWith(`${origin}/`)),
          site.origin,
        ),
      )
      .toBe(true);
    expect(outsideRequests.seen()).toEqual([]);

    await askOutside(page);

    expect(outsideRequests.take()).toEqual([{ url: OUTSIDE, method: "GET" }]);
  } finally {
    await site.close();
  }
});

test("blocks a request to this computer at an address no test serves", async ({
  page,
  outsideRequests,
}) => {
  // A dev server's address left in a site, which a visitor's computer wouldn't answer.
  const devServer = "http://localhost:5173/assets/app.js";
  await openSite(page, FIXTURE_SITE, "index.html");

  await askOutside(page, devServer);

  expect(outsideRequests.take()).toEqual([{ url: devServer, method: "GET" }]);
});

test("blocks a WebSocket outside the computer, which the test takes", async ({
  page,
  outsideRequests,
}) => {
  await openSite(page, FIXTURE_SITE, "index.html");

  expect(await openSocket(page, OUTSIDE_SOCKET)).toBe("closed");

  expect(outsideRequests.take()).toEqual([{ url: OUTSIDE_SOCKET, method: "WEBSOCKET" }]);
  expect(outsideRequests.seen()).toEqual([]);
});

test("blocks a WebSocket to this computer at an address no test serves", async ({
  page,
  outsideRequests,
}) => {
  // A dev server's hot-reload socket left in a site. Nothing need listen there: the block records
  // and closes it before it connects to anything.
  const devServer = "ws://localhost:5173/";
  await openSite(page, FIXTURE_SITE, "index.html");

  expect(await openSocket(page, devServer)).toBe("closed");

  expect(outsideRequests.take()).toEqual([{ url: devServer, method: "WEBSOCKET" }]);
});

test("lets a served site's own WebSocket through", async ({ page, outsideRequests }) => {
  const site = await serveSite(FIXTURE_SITE.dir);
  try {
    await page.goto(`${site.origin}/index.html`);

    // Its greeting came from the site's server: a socket the block closed, or mocked, gets none.
    expect(await openSocket(page, `ws://${new URL(site.origin).host}/`)).toBe(SERVED_GREETING);

    expect(outsideRequests.seen()).toEqual([]);
  } finally {
    await site.close();
  }
});
