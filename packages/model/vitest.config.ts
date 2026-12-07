import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    // Its property tests run fast-check sites through the schemas. Vitest's fixed 5 s let a loaded
    // run time a test out (#1505): the timeouts every project has, scaled to the run's workers
    // (ADR 0014).
    ...SCALED_TIMEOUTS,
  },
});
