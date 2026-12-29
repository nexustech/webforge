import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    // The Storybook stylesheets' sources, read as text by storybook-css.test.ts; Vitest empties CSS
    // otherwise.
    css: { include: [/\.storybook\/sources\.css/] },
    ...SCALED_TIMEOUTS,
  },
});
