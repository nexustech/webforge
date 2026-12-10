import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { expect, test } from "./test.js";

// The app's specs' fixture (#1978, test.ts) checks itself: after a test that fails, the app it
// launched is closed, the site file it wrote is gone with its folder, and the failure kept a
// screenshot of the window. The second test reads what the first left.

/** How long `removeWhenFree` may retry a folder still held (launch.ts, #1112). */
const REMOVE_WINDOW_MS = 170_000;

/** What the failing test, and its fixtures' teardown, left for the next test to check. */
const left: {
  pid?: number | undefined;
  folder?: string | undefined;
  attachments?: readonly string[];
} = {};

/** The fixture, with what the failing test attached read last, once every other fixture is done. */
const checked = test.extend<{ attachments: undefined }>({
  attachments: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from its first parameter, and this one needs none.
    async ({}, use, testInfo) => {
      await use(undefined);
      left.attachments = testInfo.attachments.map((attachment) => attachment.name);
    },
    { auto: true },
  ],
});

checked.describe.configure({ mode: "serial" });
checked.use({ siteFile: { name: "Fixture", build: () => undefined } });

checked(
  "a failing test is failed, with the app and its site file up (expected to fail)",
  async ({ app, page }) => {
    checked.fail();
    left.pid = app.process().pid;
    const site = (await app.evaluate(() => process.argv)).find((arg) => arg.endsWith(".wforge"));
    left.folder = site === undefined ? undefined : dirname(site);
    await expect(page.getByRole("banner")).toBeVisible();
    expect("a failure", "on purpose").toBe("the fixture's to clean up after");
  },
);

checked("closed the failed test's app, removed its folder and kept a screenshot", async () => {
  // Each test of this file reads what the one before it left: run the file whole.
  expect(left.pid, "the failing test ran first, in this worker").toBeDefined();
  const pid = left.pid ?? 0;
  const running = () => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  await expect.poll(running, { timeout: 30_000 }).toBe(false);
  expect(left.folder, "the failing test's site folder").toBeDefined();
  // As long as removeWhenFree may take on a busy Windows runner (#1112): 40 tries, 200 ms more
  // between each, about 164 s.
  checked.setTimeout(REMOVE_WINDOW_MS + 30_000);
  await expect.poll(() => existsSync(left.folder ?? ""), { timeout: REMOVE_WINDOW_MS }).toBe(false);
  expect(left.attachments).toContain("window");
});
