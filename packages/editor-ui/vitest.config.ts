import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS, scaledTimeout } from "../../vitest.load.js";

export default defineProject({
  test: {
    environment: "happy-dom",
    // Its panels' tests type and tab through React in happy-dom, slower on a busy machine: 15 s, as
    // the renderer's, scaled to the run's workers (ADR 0014).
    ...SCALED_TIMEOUTS,
    testTimeout: scaledTimeout(15_000),
    // Testing Library's waits last `WAIT_MS` (#1052).
    setupFiles: ["./vitest.waits.ts"],
    // Vitest empties CSS files by default; contrast.test.ts reads theme.css as text (?raw).
    css: { include: [/theme\.css/] },
  },
});
