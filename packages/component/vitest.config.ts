import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  // Vitest's defaults, scaled to the run's workers (ADR 0014).
  test: { ...SCALED_TIMEOUTS },
});
