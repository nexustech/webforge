import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    ...SCALED_TIMEOUTS,
    // React's act() told it runs in a test, once for every file (#991); and waits that last
    // `WAIT_MS` (#1052).
    setupFiles: ["../../vitest.react-act.ts", "../../vitest.wait-for.ts"],
    // Puck's stylesheet as text, which the DOM contract test reads for what it names (A20);
    // Vitest hands every other stylesheet over empty.
    css: { include: [/@puckeditor\/core\/dist\/index\.css/] },
  },
});
