import { availableParallelism } from "node:os";

// Test timeouts under load (ADR 0014, #446): a test's timeout is a limit on how long it may take,
// set for CI's runners, where `pnpm test` runs 2 workers (4 vCPUs, `maxWorkers: "50%"`). On a
// machine with more threads the run has more workers, which share its CPU with each other (and
// with whatever else it runs), so each test may take as much longer as there are more of them.

/** How many workers a run has: half the CPU threads. `vitest.config.ts` runs this many. */
export const WORKERS = Math.max(1, Math.floor(availableParallelism() / 2));

/** How much longer than on CI a test may take in this run: never less. */
export const TIMEOUT_SCALE = Math.max(1, WORKERS / 2);

/** A timeout set for CI, for this run. */
export const scaledTimeout = (ms: number): number => Math.round(ms * TIMEOUT_SCALE);

/**
 * Every project's timeouts (ADR 0014, #1505): Vitest's defaults (5 s a test, 10 s a hook) scaled
 * to the run's workers, and the scale itself for a test that sets its own (`scaledTestTimeout()`
 * reads it). Each `vitest.config.ts` spreads it, so a number changes in one place; a project whose
 * tests need longer sets its own `testTimeout` after it, scaled too.
 */
export const SCALED_TIMEOUTS = {
  testTimeout: scaledTimeout(5_000),
  hookTimeout: scaledTimeout(10_000),
  provide: { timeoutScale: TIMEOUT_SCALE },
};

/**
 * How long a test waits for what it waits for, by default (ADR 0014 §4, #1052): Testing Library's
 * `waitFor` and `findBy…`, `vi.waitFor` and `expect.poll`, whose own default of one second ran out
 * on a busy machine before React had drawn. A wait ends as soon as what it waits for happens, so a
 * generous one costs nothing; it stays under the tests' 15 s, so a test that never gets there fails
 * on its wait, which says what it was waiting for.
 */
export const WAIT_MS = scaledTimeout(10_000);

/**
 * Site Check's cost test (ADR 0016), from `packages/site-check`. It times the rules against a copy
 * of the site through JSON. Coverage counts every block of the rules' JavaScript as it runs, but
 * not the native JSON copy, so under coverage the rules read as up to twice as costly (#698). So
 * `pnpm test` leaves it out, and `pnpm test:compiled`, which runs without coverage, runs it.
 */
export const SITE_CHECK_COST_TEST = "src/check-cost.test.ts";
