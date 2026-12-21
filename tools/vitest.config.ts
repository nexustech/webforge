import { configDefaults, defineProject } from "vitest/config";
import { SCALED_TIMEOUTS, scaledTimeout } from "../vitest.load.js";

export default defineProject({
  test: {
    // The UI-string guard's fixtures include a *.test.tsx that the guard must skip; it is data.
    exclude: [...configDefaults.exclude, "test/fixtures/**"],
    // Vitest's defaults, scaled to the run's workers (ADR 0014): its checks run the compilers.
    ...SCALED_TIMEOUTS,
    // An `expect.poll` waits 4 s scaled (ADR 0014 §4), not its own 1 s, which a busy machine can
    // outlast (#2700). It ends as soon as what it waits for happens, and stays under the tests' 5 s,
    // so a test that never gets there fails on its wait, which says what it was waiting for.
    expect: { poll: { timeout: scaledTimeout(4_000) } },
  },
});
