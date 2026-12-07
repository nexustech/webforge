import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    // Its fast-check undo invariants replay long runs of edits: CPU-bound work, slower when the
    // run's other workers share the machine (#531). Vitest's defaults (5 s, hooks 10 s), scaled to
    // the run's workers (ADR 0014).
    ...SCALED_TIMEOUTS,
  },
});
