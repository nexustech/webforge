import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { benchResultSchema } from "@webforge/tools/lib/bench-result";
import type { TestContext } from "vitest";

// One benchmark of the suite (5.1, standards §5): run, written to `results/<name>.json`, and its
// median printed beside its budget (architecture §10). Nothing is asserted here: CI compares two
// commits' results, run in interleaved rounds on one runner (`tools/src/compare-bench.ts`,
// ADR 0022), since a shared runner's speed isn't the reference machine's, and the budgets are the
// app's end to end (`pnpm e2e:perf`).

/**
 * Whether this runs bundled: `bench/build.ts` defines it (ADR 0022 decision 5). Each result says
 * so. `tools/src/compare-bench.ts` compares two runs that both did, or neither; a base that didn't
 * against a head that did is timed with a warning, and any other mix fails (#2226).
 */
const BUNDLED = process.env.WEBFORGE_BENCH_BUNDLED === "true";

/** How a benchmark runs: a fixed number of iterations for the slow ones, or for long enough. */
export type MeasureOptions = {
  /** The app's budget for all of what this is part of, in milliseconds (§10); printed only. */
  readonly budgetMs?: number;
  readonly iterations?: number;
  /** The least time to keep iterating for, in milliseconds. */
  readonly time?: number;
  readonly warmupIterations?: number;
};

/**
 * Runs `fn` as benchmark `name` in the test whose `bench` fixture this is, writes its result to
 * `results/<name>.json`, and prints its median.
 */
export async function measure(
  bench: TestContext["bench"],
  name: string,
  fn: () => unknown,
  options: MeasureOptions = {},
): Promise<void> {
  const { budgetMs, ...run } = options;
  const file = join(import.meta.dirname, "..", "results", `${name}.json`);
  const result = await bench(name, { writeResult: file }, fn).run(run);
  if (BUNDLED) {
    const written = benchResultSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    writeFileSync(file, JSON.stringify({ ...written, bundled: true }));
  }
  const median = result.latency.p50 ?? result.latency.mean;
  console.log(
    `${name}: median ${median.toFixed(2)} ms` +
      (budgetMs === undefined ? "" : `, the app's budget for all of it ${budgetMs} ms (§10)`),
  );
}
