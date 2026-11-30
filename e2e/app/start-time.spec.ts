import { expect, test } from "@playwright/test";
import { launchDesktopApp, waitForCanvas } from "./launch.js";

// The app's start doesn't count against a test's timeout (#1582): on a slow Windows runner, the
// launch took 19 s of a test's 60, and the test ran out of time while its export was still saving.

test("adds the app's launch and its canvas's start to the test's timeout, and no more (#1582)", async () => {
  const timeout = test.info().timeout;
  const started = performance.now();
  const app = await launchDesktopApp();
  try {
    await waitForCanvas(await app.firstWindow());
    // The window's own wait isn't added, so the start took at most this long.
    const took = Math.ceil(performance.now() - started);
    expect(test.info().timeout, "the start's time is added").toBeGreaterThan(timeout);
    // Each of the two steps rounds its time up.
    expect(test.info().timeout, "nothing more is added").toBeLessThanOrEqual(timeout + took + 2);
  } finally {
    await app.close();
  }
});
