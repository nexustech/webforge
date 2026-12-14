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
 * Throws the first of `errors` now, and each further one on a tick of its own; nothing when there
 * are none. `deferredCommands`' held actions use it (#2437): they run from a timer or a microtask,
 * where a throw reaches the window's error reporting as {@link reportLater}'s would, so it keeps
 * #2437's behaviour and its tests as they were, not a caller that needs the throw at once.
 */
export function throwAfter(errors: readonly unknown[]): void {
  const [first, ...more] = errors;
  reportLater(more);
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
