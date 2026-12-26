import { z } from "zod";

// A benchmark's result as vitest writes it (ADR 0022): `bench/src/measure.ts` adds whether it ran
// bundled, and `tools/src/compare-bench.ts` reads it. Its own module, so the benchmarks' bundles
// take only this, not compare-bench's command line. Imported as `@webforge/tools/lib/bench-result`.

/**
 * Loose: what this doesn't read, vitest's other figures, is kept when `measure.ts` adds `bundled`
 * to it.
 */
export const benchResultSchema = z.looseObject({
  latency: z.looseObject({
    /** The fastest sample, which the gate judges (ADR 0022 decision 3, #2798). */
    min: z.number().nonnegative(),
    p50: z.number().nonnegative().optional(),
    mean: z.number().nonnegative(),
  }),
  /** Written by `bench/src/measure.ts` when the benchmark ran bundled (#2226, ADR 0022 decision 5). */
  bundled: z.literal(true).optional(),
});
