# @webforge/test-run

What a Vitest run provides its tests (ADR 0014, #2467):

- `scaledTestTimeout(ms)`: a test's own timeout, set for CI's runners and scaled to the run's workers. Its package's `vitest.config.ts` provides the scale (`SCALED_TIMEOUTS` from `vitest.load.ts`), and a package that provides none is told so.
- `shortLimit(ms, reason)`, from `@webforge/test-run/limits`: a limit or a wait shorter than the generous ones every test has, and why (#3099). It imports nothing, so Playwright's tests take it too. `tools/src/short-limits.test.ts` refuses a short one written any other way.
- `workflowCommand(kind, title, message)`, from `@webforge/test-run/workflow-commands`: a note on a GitHub run's page, escaped as GitHub needs, and `appendStepSummary(markdown)`, a line of the job's summary there. It loads no Vitest either: the E2E tests and `tools/src/e2e-chosen.ts` print theirs with it.
- `reactCompiled()`: whether the code under test was compiled by the React Compiler (`pnpm test:compiled`, ADR 0010).

It takes nothing of ours (`test-run-is-a-leaf` in `.dependency-cruiser.mjs`), so every package's tests may take it, those below the engine included. `@webforge/test-utils/vitest` re-exports the first, the second and the last. Tests and the packages' Vitest files only (`test-run-only-in-tests`).
