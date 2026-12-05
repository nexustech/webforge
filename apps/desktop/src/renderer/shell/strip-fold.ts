import { useCallback, useLayoutEffect, useState } from "react";

/**
 * A tab strip's tabs: their names shown, or folded to icons once the names didn't fit, with how
 * wide the names needed to be (#1781).
 */
export type StripFold =
  | { readonly folded: false }
  | { readonly folded: true; readonly names: number };

/**
 * How much more room than its names needed a folded strip must have before it shows them again,
 * so a column dragged back and forth across the point doesn't flicker between the two (#1781).
 */
export const UNFOLD_MARGIN_PX = 16;

/**
 * The fold once the strip is measured: `room`, the room it has for its tabs, and `names`, how wide
 * its tabs are as drawn, which is their names' width while they show. A pixel's leeway, as the
 * two round apart.
 */
export function nextStripFold(fold: StripFold, room: number, names: number): StripFold {
  if (!fold.folded) return names > room + 1 ? { folded: true, names } : fold;
  return room >= fold.names + UNFOLD_MARGIN_PX ? { folded: false } : fold;
}

/**
 * Whether `list`, a tab strip's list, shows its tabs as icons: once their names don't fit, and
 * until there's room for them again ({@link nextStripFold}), measured as it's resized. Never while
 * `enabled` is false. A new `names` (a panel added, a title changed) shows the names and measures
 * again.
 */
export function useStripFold(list: HTMLElement | null, enabled: boolean, names: string): boolean {
  const [fold, setFold] = useState<StripFold>({ folded: false });
  const measure = useCallback(() => {
    if (list !== null) setFold((last) => nextStripFold(last, list.clientWidth, list.scrollWidth));
  }, [list]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new names show, and are measured anew.
  useLayoutEffect(() => {
    setFold({ folded: false });
    if (list === null || !enabled) return;
    const Observer = list.ownerDocument.defaultView?.ResizeObserver;
    if (Observer === undefined) return;
    const resized = new Observer(measure);
    resized.observe(list);
    return () => resized.disconnect();
  }, [list, enabled, names, measure]);
  // After each drawing of the names: the list keeps its width as its tabs change, so its observer
  // doesn't see names grown past it. Unchanged, nextStripFold gives the same fold, and nothing
  // draws again.
  useLayoutEffect(() => {
    if (enabled && !fold.folded) measure();
  });
  return enabled && fold.folded;
}
