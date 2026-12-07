import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    ...SCALED_TIMEOUTS,
    // Integration tests write real SQLite files with synchronous=FULL; every commit waits for
    // fsync, which takes 20x longer on CI's Windows runners than on a developer machine.
    testTimeout: 30_000,
  },
});
