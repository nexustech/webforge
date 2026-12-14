import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    // Its own tests read the scale it hands every package's tests (ADR 0014).
    ...SCALED_TIMEOUTS,
  },
});
