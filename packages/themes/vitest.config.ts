import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS, scaledTimeout } from "../../vitest.load.js";

export default defineProject({
  test: {
    // Its tests check every theme's colours and fonts. Vitest's fixed 5 s let a loaded run time a
    // test out (#1505): the timeouts every project has, scaled to the run's workers (ADR 0014).
    ...SCALED_TIMEOUTS,
    // The contrast fixes' any-order property: 300 whole-palette changes on every curated theme,
    // which took 1.9–5.2 s on Windows runners (#2464). This package can't take
    // `@webforge/test-utils` for `scaledTestTimeout`: turbo refuses the loop it would make, themes
    // (dev) → test-utils → engine → site-components → (dev) themes.
    testTimeout: scaledTimeout(20_000),
  },
});
