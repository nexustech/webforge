/** How long after telling one progress event the next is told. */
const APART_MS = 1_000;

/**
 * `tell`, called at most once a second: at once the first time, and not at all for a call within a
 * second of the last one told. For progress that only shows a job is still moving (#2842), never
 * for steps the person is shown, which would stop at the first of each second (#2909). The
 * main process counts a job's quiet time in minutes: a site's thousands of files, or its pages at
 * each edit of a live preview, would send it thousands of messages.
 */
export function atMostOnceASecond<T extends readonly unknown[]>(
  tell: (...given: T) => void,
): (...given: T) => void {
  let told = Number.NEGATIVE_INFINITY;
  return (...given) => {
    const now = performance.now();
    if (now - told < APART_MS) return;
    told = now;
    tell(...given);
  };
}
