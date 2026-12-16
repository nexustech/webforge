import { defineConfig } from "vitest/config";

// The benchmarks (5.1, standards §5): `pnpm bench` from the repository root. It runs the bundles
// `build.ts` makes of `src/*.bench.ts`, so what's timed is the code as the app ships it, not
// vitest's module runner (#2226, ADR 0022 decision 5). One file at a time, so the machine's cores
// don't share out between them and skew the timings, and long enough for a full export's
// iterations.
export default defineConfig({
  test: {
    benchmark: { include: ["dist/*.bench.mjs"] },
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 120_000,
  },
});
