import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    ...SCALED_TIMEOUTS,
    setupFiles: ["../../vitest.wait-for.ts"],
  },
});
