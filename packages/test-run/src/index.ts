import { inject } from "vitest";

// What a Vitest run provides its tests (ADR 0014, #2467): its timeouts' scale, and whether its code
// was compiled by the React Compiler. A package of its own, depending on nothing of ours, so every
// package's tests may take it: @webforge/test-utils, which re-exports it, depends on the engine,
// and a package below the engine taking test-utils makes a loop turbo refuses (PR 2465).

declare module "vitest" {
  export interface ProvidedContext {
    /** How much longer than on CI a test may take in this run (`vitest.load.ts`, ADR 0014). */
    readonly timeoutScale: number;
    /** The code under test was compiled by the React Compiler (`pnpm test:compiled`, ADR 0010). */
    readonly reactCompiled?: boolean;
  }
}

/**
 * Whether this run's code was compiled by the React Compiler, as the app's is: for a test of what
 * only the compiler gives, such as a component that its parent's memoised props let skip a render.
 */
export const reactCompiled = (): boolean => inject("reactCompiled") === true;

/**
 * `ms` scaled by `scale`, the run's (ADR 0014): told, rather than given CI's timeout, when the
 * package's `vitest.config.ts` provides none.
 */
export function scaled(ms: number, scale: number | undefined): number {
  if (scale === undefined) {
    throw new Error(
      "No timeoutScale provided: add `provide: { timeoutScale }` to this package's vitest.config.ts (ADR 0014)",
    );
  }
  return Math.round(ms * scale);
}

/**
 * A test's own timeout, set for CI's runners, scaled to the run's workers (ADR 0014): for a test
 * that sets one longer than its package's default. Its package's `vitest.config.ts` provides the
 * scale; a package that doesn't can't use this, and is told so rather than given CI's timeout.
 */
export const scaledTestTimeout = (ms: number): number =>
  scaled(ms, inject("timeoutScale") as number | undefined);
