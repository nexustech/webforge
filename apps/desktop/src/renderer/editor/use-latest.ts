import { useLayoutEffect, useRef } from "react";

/**
 * `value` as the component last drew it, for code that runs later than the draw: a promise's
 * answer, a timer, an effect that shouldn't run again for it, a clean-up as the component goes.
 * Kept up to date as each draw commits, before any effect or answer can read it.
 */
export function useLatest<T>(value: T): { readonly current: T } {
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });
  return latest;
}
