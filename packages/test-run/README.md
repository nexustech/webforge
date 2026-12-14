# @webforge/test-run

What a Vitest run provides its tests (ADR 0014, #2467):

- `scaledTestTimeout(ms)`: a test's own timeout, set for CI's runners and scaled to the run's workers. Its package's `vitest.config.ts` provides the scale (`SCALED_TIMEOUTS` from `vitest.load.ts`), and a package that provides none is told so.
- `reactCompiled()`: whether the code under test was compiled by the React Compiler (`pnpm test:compiled`, ADR 0010).

It takes nothing of ours (`test-run-is-a-leaf` in `.dependency-cruiser.mjs`), so every package's tests may take it, those below the engine included. `@webforge/test-utils/vitest` re-exports both. Tests and the packages' Vitest files only (`test-run-only-in-tests`).
