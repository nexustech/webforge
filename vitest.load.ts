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
const scaledTimeout = (ms: number): number => Math.round(ms * TIMEOUT_SCALE);

/**
 * How long a test or a hook may take before it counts as hung (#3099). It's there to end one that
 * would never finish, not to say how fast a test should be: one that takes 0.1 s once took 17 s on
 * CI, with nothing wrong in it (#1546).
 */
const HUNG_MS = 60_000;

/**
 * How long a test waits for what it waits for, by default (ADR 0014 §4, #1052): Testing Library's
 * `waitFor` and `findBy…`, `vi.waitFor` and `expect.poll`, whose own default of one second ran out
 * on a busy machine before React had drawn. A wait ends as soon as what it waits for happens, so a
 * generous one costs nothing; it stays well under `HUNG_MS`, so a test that never gets there fails
 * on its wait, which says what it was waiting for.
 */
export const WAIT_MS = scaledTimeout(10_000);

/**
 * Every project's limits (ADR 0014, #1505, #3099): `HUNG_MS` for a test and a hook, and `WAIT_MS`
 * for an `expect.poll`, scaled to the run's workers, and the scale itself for a test that sets its
 * own (`scaledTestTimeout()` reads it). Each `vitest.config.ts` spreads it, so a number changes in
 * one place. A shorter limit needs a written reason: `shortLimit()`.
 */
export const SCALED_TIMEOUTS = {
  testTimeout: scaledTimeout(HUNG_MS),
  hookTimeout: scaledTimeout(HUNG_MS),
  expect: { poll: { timeout: WAIT_MS } },
  provide: { timeoutScale: TIMEOUT_SCALE },
};
