import { logFailure } from "./log.js";

/** Listeners by event, each optional: `ProjectSessionEvents` or `PageEvents`. */
type Events<E> = { readonly [Event in keyof E]?: (...args: never[]) => void };

/**
 * Tells every listener of `event`, in order. One that throws is logged as `failure`, by its code
 * only, and the others are still told: one feature's failure never stops another hearing of a site
 * or a page (#2682). `failure` names the event, never an address or anything from the site.
 */
export function tellEach<E extends Events<E>, Event extends keyof E>(
  listeners: readonly E[],
  event: Event,
  failure: string,
  ...args: Parameters<NonNullable<E[Event]>>
): void {
  for (const listener of listeners) {
    try {
      (listener[event] as ((...each: typeof args) => void) | undefined)?.(...args);
    } catch (error) {
      logFailure(failure, error);
    }
  }
}
