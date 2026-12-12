import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS, scaledTimeout, WAIT_MS } from "../../vitest.load.js";

export default defineProject({
  test: {
    // The renderer's tests drive React panels and dialogs in happy-dom: CPU-bound work, not
    // waiting. When other checks or E2E share the machine, a few took past the 5 s default. Scaled
    // to the run's workers (ADR 0014); a test that sets its own scales it with `timeoutScale`.
    ...SCALED_TIMEOUTS,
    testTimeout: scaledTimeout(15_000),
    // React's act() told it runs in a test, once for every file (#991); and waits that last
    // `WAIT_MS` (#1052).
    setupFiles: ["../../vitest.react-act.ts", "./vitest.waits.ts"],
    // Electron's binary unpacked once, before any worker starts, as two at once raced (#2390).
    globalSetup: ["./vitest.electron.ts"],
    expect: { poll: { timeout: WAIT_MS } },
  },
});
