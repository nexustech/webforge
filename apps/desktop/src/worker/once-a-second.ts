/** How long after telling one progress event the next is told. */
const APART_MS = 1_000;

/**
 * `tell`, called at most once a second: at once the first time, and not at all for a call within a
 * second of the last one told. For progress that only shows a job is still moving (#2842), as the
 * main process counts a job's quiet time in minutes: a site's thousands of files, or its pages at
 * each edit of a live preview, would send it thousands of messages.
 */
export function atMostOnceASecond<T extends readonly unknown[]>(
  tell: (...given: T) => void,
): (...given: T) => void {
  let told: number | undefined;
  return (...given) => {
    const now = performance.now();
    if (told !== undefined && now - told < APART_MS) return;
    told = now;
    tell(...given);
  };
}
