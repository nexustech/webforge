import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    ...SCALED_TIMEOUTS,
    // React's act() told it runs in a test, once for every file (#991); and waits that last
    // `WAIT_MS` (#1052).
    setupFiles: ["../../vitest.react-act.ts", "../../vitest.wait-for.ts", "./vitest.waits.ts"],
    // Electron's binary unpacked once, before any worker starts, as two at once raced (#2390).
    globalSetup: ["./vitest.electron.ts"],
  },
});
