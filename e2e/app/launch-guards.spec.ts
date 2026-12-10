import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closedIfItThrows, REMOVE_WINDOW_MS, removedIfItThrows, removeWhenFree } from "./launch.js";
import { expect, test } from "./test.js";

// What a launch that fails part way leaves behind (#2292), with no app: launch.ts's guards given a
// stand-in for one. An app started and never returned is closed; folders made for a launch that
// never started are removed; and the error people see is always the launch's own.

/** A stand-in app: how many times it was closed, and a close that can fail. */
function standIn(closeFails = false) {
  const app = {
    closed: 0,
    close: async () => {
      app.closed += 1;
      if (closeFails) throw new Error("the close failed too");
    },
  };
  return app;
}

test("closes the app when a step after its launch throws, and throws the step's own error", async () => {
  const app = standIn();
  const failed = new Error("its window never settled");
  await expect(
    closedIfItThrows(app, async () => {
      throw failed;
    }),
  ).rejects.toBe(failed);
  expect(app.closed).toBe(1);
});

test("throws the step's error, not the close's, when the close fails too", async () => {
  const app = standIn(true);
  const failed = new Error("its window never settled");
  await expect(
    closedIfItThrows(app, async () => {
      throw failed;
    }),
  ).rejects.toBe(failed);
  expect(app.closed).toBe(1);
});

test("returns the app, not closed, when every step passes", async () => {
  const app = standIn();
  await expect(closedIfItThrows(app, async () => undefined)).resolves.toBe(app);
  expect(app.closed).toBe(0);
});

test("removes the folders made for a launch that throws, and throws its error", async () => {
  test.setTimeout(REMOVE_WINDOW_MS + 30_000);
  const folders = [0, 1].map(() => mkdtempSync(join(tmpdir(), "webforge-e2e-guard-")));
  const failed = new Error("Electron didn't start");
  await expect(
    removedIfItThrows(folders, async () => {
      throw failed;
    }),
  ).rejects.toBe(failed);
  for (const folder of folders) {
    await expect.poll(() => existsSync(folder), { timeout: REMOVE_WINDOW_MS }).toBe(false);
  }
});

test("leaves the folders to the app's close when the launch succeeds", async () => {
  const folder = mkdtempSync(join(tmpdir(), "webforge-e2e-guard-"));
  try {
    await expect(removedIfItThrows([folder], async () => "launched")).resolves.toBe("launched");
    // A few of removeWhenFree's retry intervals later, still there: no removal was started.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(existsSync(folder)).toBe(true);
  } finally {
    await removeWhenFree(folder);
  }
});
