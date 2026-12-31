/**
 * How many steps a limit is counted in, each started as the last one ends. A computer that sleeps
 * finds its timer overdue on waking, so one timer for the whole limit would end a job that was
 * going well; a step in its place is all a sleep can use up.
 */
const STEPS = 10;

/** A time limit under way; see {@link startTimeLimit}. */
export type TimeLimit = {
  /** Counts the whole time again from now, stopped or not. */
  restart(): void;
  stop(): void;
};

/** Calls `over` once `ms` have passed, unless it's stopped, or started again, first. */
export function startTimeLimit(ms: number, over: () => void): TimeLimit {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const step = (left: number) => {
    timer = setTimeout(() => (left > 1 ? step(left - 1) : over()), ms / STEPS);
  };
  const stop = () => clearTimeout(timer);
  step(STEPS);
  return {
    restart: () => {
      stop();
      step(STEPS);
    },
    stop,
  };
}
