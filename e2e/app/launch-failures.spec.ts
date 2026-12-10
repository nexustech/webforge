import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { launchDesktopApp, REMOVE_WINDOW_MS } from "./launch.js";
import { expect, test } from "./test.js";

// A launch that fails part way leaves nothing behind (#2292), driven through launch() itself with
// its test-only steps: an app started and never returned is closed, its process ended and its
// folders removed; folders made for a launch that never started are removed; and the error is
// the failed step's own.

/** Whether the process `pid` is still running. */
const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("closes an app whose launch fails after it has started, and removes its folders", async () => {
  test.setTimeout(REMOVE_WINDOW_MS + 60_000);
  const failed = new Error("a step after the start failed");
  const left: { pid?: number | undefined; folders: string[] } = { folders: [] };
  await expect(
    launchDesktopApp({
      afterStart: async (app) => {
        left.pid = app.process().pid;
        left.folders.push(await app.evaluate(({ app: main }) => main.getPath("userData")));
        const site = (await app.evaluate(() => process.argv)).find((arg) =>
          arg.toLowerCase().endsWith(".wforge"),
        );
        if (site !== undefined) left.folders.push(dirname(site));
        throw failed;
      },
    }),
  ).rejects.toBe(failed);
  expect(left.pid, "the started app's process").toBeDefined();
  await expect.poll(() => running(left.pid ?? 0), { timeout: 60_000 }).toBe(false);
  expect(left.folders).toHaveLength(2);
  for (const folder of left.folders) {
    await expect.poll(() => existsSync(folder), { timeout: REMOVE_WINDOW_MS }).toBe(false);
  }
});

test("removes the folders made for a launch that fails before Electron starts", async () => {
  test.setTimeout(REMOVE_WINDOW_MS + 30_000);
  const failed = new Error("a step before the start failed");
  const made: string[] = [];
  await expect(
    launchDesktopApp({
      beforeStart: (folders) => {
        made.push(...folders);
        throw failed;
      },
    }),
  ).rejects.toBe(failed);
  // Its user data and its new site's folder.
  expect(made).toHaveLength(2);
  for (const folder of made) {
    await expect.poll(() => existsSync(folder), { timeout: REMOVE_WINDOW_MS }).toBe(false);
  }
});
