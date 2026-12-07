import { defineProject } from "vitest/config";
import { SCALED_TIMEOUTS } from "../../vitest.load.js";

export default defineProject({
  test: {
    // Its tests render Puck in happy-dom: CPU-bound work, slower when the run's other workers
    // share the machine (#531). Vitest's defaults (5 s, hooks 10 s), scaled to the run's workers
    // (ADR 0014).
    ...SCALED_TIMEOUTS,
    // React's act() told it runs in a test, once for every file (#991).
    setupFiles: ["../../vitest.react-act.ts"],
    // Puck's stylesheet as text, which the DOM contract test reads for what it names (A20);
    // Vitest hands every other stylesheet over empty.
    css: { include: [/@puckeditor\/core\/dist\/index\.css/] },
  },
});
