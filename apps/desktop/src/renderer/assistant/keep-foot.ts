import { type RefObject, useLayoutEffect, useRef } from "react";

/** A scrolling element's measures, as the DOM gives them. */
type Scrolled = Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">;

/** Whether `shown` is scrolled to its foot (within a pixel's rounding). */
export function atFoot(shown: Scrolled): boolean {
  return shown.scrollHeight - shown.scrollTop - shown.clientHeight <= 1;
}

/** Props for the element {@link useKeepFoot} keeps at its foot. */
type KeepFoot<T extends HTMLElement> = {
  readonly ref: RefObject<T | null>;
  readonly onScroll: () => void;
};

/**
 * Keeps an element at its foot as it gets shorter, when it was there (#2648): the conversation keeps
 * its last reply in view as the message box under it grows. Where it was is read as React draws
 * each change and as it's scrolled; a drawing that finds it shorter puts it back at its foot before
 * the browser paints. Not on a `ResizeObserver`'s report, which comes once per rendering update and
 * so misses a height the conversation had between two of them (a scroll and a paste in one task);
 * and not as the text changes, by when the browser has already grown the box. A reply that grows
 * doesn't move it: only a shorter element does.
 */
export function useKeepFoot<T extends HTMLElement>(): KeepFoot<T> {
  const ref = useRef<T>(null);
  const last = useRef<{ readonly atFoot: boolean; readonly height: number } | undefined>(undefined);
  const read = () => {
    const shown = ref.current;
    last.current =
      shown === null ? undefined : { atFoot: atFoot(shown), height: shown.clientHeight };
  };
  useLayoutEffect(() => {
    const shown = ref.current;
    const before = last.current;
    if (shown !== null && before?.atFoot === true && shown.clientHeight < before.height) {
      shown.scrollTop = shown.scrollHeight;
    }
    read();
  });
  return { ref, onScroll: read };
}
