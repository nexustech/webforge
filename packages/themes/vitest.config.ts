import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS, scaledTimeout } from "../../vitest.load.js";

export default defineProject({
  test: {
    // Its tests check every theme's colours and fonts. Vitest's fixed 5 s let a loaded run time a
    // test out (#1505): the timeouts every project has, scaled to the run's workers (ADR 0014).
    ...SCALED_TIMEOUTS,
    // The contrast fixes' any-order property: 300 whole-palette changes on every curated theme,
    // which took 1.9–5.2 s on Windows runners (#2464). Its package can't take
    // `@webforge/test-utils` for `scaledTestTimeout`: test-utils builds on the engine, which builds
    // on the site components, which build on the themes, a cycle turbo refuses.
    testTimeout: scaledTimeout(20_000),
  },
});
