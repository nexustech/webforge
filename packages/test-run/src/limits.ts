// A test's shorter limits, and why each is short (ADR 0014, #3099). It imports nothing, so that
// Playwright's tests can take it as well as Vitest's.

/**
 * `ms`, for a limit or a wait shorter than the generous ones every test has: 60 s for a test, 30 s
 * for a wait in the app's and the exported site's tests, 10 s for one in a unit test. `reason` says
 * what the short limit is for, such as the wait it has to end before. Without one, a test fails now
 * and then on a busy computer with nothing wrong. `tools/src/short-limits.test.ts` refuses a
 * shorter limit written any other way.
 */
export function shortLimit(ms: number, reason: string): number {
  if (reason.trim() === "") throw new Error(`A limit of ${ms} ms needs a reason (ADR 0014)`);
  return ms;
}
