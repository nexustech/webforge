import { configDefaults, defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../vitest.load.js";

export default defineProject({
  test: {
    setupFiles: ["../vitest.wait-for.ts"],
    // The UI-string guard's fixtures include a *.test.tsx that the guard must skip; it is data.
    exclude: [...configDefaults.exclude, "test/fixtures/**"],
    ...SCALED_TIMEOUTS,
  },
});
