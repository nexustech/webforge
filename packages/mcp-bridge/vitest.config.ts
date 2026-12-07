import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    // Each test starts HTTP servers, and one bundles the bridge and runs it in a child process:
    // slower when the run's other workers share the machine. Vitest's defaults (5 s, hooks 10 s),
    // scaled to the run's workers (ADR 0014).
    ...SCALED_TIMEOUTS,
  },
});
