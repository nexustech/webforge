import type { CheckRule, CheckSteps } from "./types.js";

/** Runs `steps` to their end, and answers with what they end with. */
function drained<T>(steps: Generator<void, T>): T {
  let step = steps.next();
  while (step.done !== true) step = steps.next();
  return step.value;
}

/** A rule's `check` and its `steps`, both by `steps` (#3072). */
export const inSteps = (steps: CheckSteps): Pick<CheckRule, "check" | "steps"> => ({
  check: (input) => drained(steps(input)),
  steps,
});
