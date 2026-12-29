import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    environment: "happy-dom",
    ...SCALED_TIMEOUTS,
    // Waits last `WAIT_MS` (#1052).
    setupFiles: ["../../vitest.wait-for.ts", "./vitest.waits.ts"],
    // Vitest empties CSS files by default; contrast.test.ts reads theme.css as text (?raw).
    css: { include: [/theme\.css/] },
  },
});
