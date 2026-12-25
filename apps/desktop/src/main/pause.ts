import { setTimeout as wait } from "node:timers/promises";

/**
 * Waits `ms`, or less if `signal` aborts: none if it has already. Node's timer leaves no listener
 * on `signal`, which a reply's busy retries share (#2557).
 */
export const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  wait(ms, undefined, { signal }).catch(() => undefined);
