import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    // Its rules run over whole sites, and the read-count test over five and ten large pages:
    // CPU-bound work, slower when the run's other workers share the machine (#555). Vitest's
    // defaults (5 s, hooks 10 s), scaled to the run's workers (ADR 0014).
    ...SCALED_TIMEOUTS,
  },
});
