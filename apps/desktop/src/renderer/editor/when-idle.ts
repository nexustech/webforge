/**
 * Time left in an idle period below which work done in parts waits for the next one rather than
 * start another. Each part takes a few milliseconds on a large site (ADR 0016).
 */
export const IDLE_MARGIN_MS = 4;

/**
 * The longest work waits for an idle period. Site Check, in a window that has none for that long,
 * runs what's left a turn after another, so it shows the report in about a second, not a rule a second:
 * 35 rules, 35 s, which left a fixed problem showing in a busy window (#1207).
 */
const IDLE_TIMEOUT_MS = 1000;

/** Calls `work` once the renderer is idle; on the next turn where it has no idle callbacks. */
export function whenIdle(work: (deadline?: IdleDeadline) => void): void {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(work, { timeout: IDLE_TIMEOUT_MS });
  } else {
    setTimeout(work, 0);
  }
}
