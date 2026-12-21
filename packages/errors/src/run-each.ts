// The renderer's and Node's timer, which this package's types (neither DOM's nor Node's, being
// for both) don't include. Declared for this module only, as `commands`' web-globals.ts declares
// its own for the whole package: the runtime's global is what's called.
declare function setTimeout(callback: () => void, ms: number): unknown;

/**
 * Calls `run` with every item in turn, each even when one before it throws, and returns what they
 * threw, in order (#2437, #2461). Nothing is swallowed: the caller reports the errors, with
 * {@link throwAfter} or {@link reportLater}.
 */
export function runEach<T>(items: Iterable<T>, run: (item: T) => void): unknown[] {
  const errors: unknown[] = [];
  for (const item of items) {
    try {
      run(item);
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

/**
 * Awaits `run` for every item in turn, each even when one before it throws or rejects, and returns
 * what they threw, in order: {@link runEach} for steps that wait (#2533). A `run` that throws before
 * it returns a promise is caught the same way.
 */
export async function runEachAsync<T>(
  items: Iterable<T>,
  run: (item: T) => Promise<void> | void,
): Promise<unknown[]> {
  const errors: unknown[] = [];
  for (const item of items) {
    try {
      await run(item);
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

/**
 * Throws the first of `errors` now, and hands each further one to `reportRest`; nothing when there
 * are none. By default the rest go to {@link reportLater}, each on a tick of its own, for renderer
 * code, where a throw from a timer reaches the window's error reporting:
 * - `deferredCommands`' held actions (#2437), which run from a timer or a microtask;
 * - the history's stores (#2491), whose caller gets the first.
 *
 * A caller with a log of its own passes how to report there: the renderer's disposers log the
 * rest with `reportFailure` (#2491). Never the default in main's process, where a throw from a
 * timer is an uncaught exception, not a report.
 */
export function throwAfter(
  errors: readonly unknown[],
  reportRest: (rest: readonly unknown[]) => void = reportLater,
): void {
  const [first, ...more] = errors;
  if (more.length > 0) reportRest(more);
  if (errors.length > 0) throw first;
}

/**
 * Throws each of `errors` on a tick of its own, none now. For a caller that must return a result
 * whatever threw: the canvas's history handlers (#2461), whose result says whether Esc was handled,
 * so a keydown can still stop it. Each error reaches the window's error reporting (the renderer's
 * `installErrorReporting`, then main's local crash report) on its own, with its own stack frames:
 * one AggregateError's report would keep only these.
 */
export function reportLater(errors: readonly unknown[]): void {
  for (const error of errors) {
    setTimeout(() => {
      throw error;
    }, 0);
  }
}
