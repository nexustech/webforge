// Numbers and times summed up, for the scripts that report on CI: `ci-headroom.ts`,
// `ci-openings.ts`, `e2e-durations.ts` and `merge-stages.ts`.

/** The minutes from one of GitHub's times to another. */
export const minutesBetween = (from: string, to: string): number =>
  (Date.parse(to) - Date.parse(from)) / 60_000;

/**
 * A set of numbers summed up: how many, their median, their 75th and 90th percentiles and the
 * largest.
 */
export type Spread = {
  readonly count: number;
  readonly median: number;
  readonly p75: number;
  readonly p90: number;
  readonly max: number;
};

/** `values` summed up; all zeros when there are none. */
export function spread(values: readonly number[]): Spread {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (share: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  if (sorted.length === 0) return { count: 0, median: 0, p75: 0, p90: 0, max: 0 };
  const middle = sorted.length / 2;
  const median = Number.isInteger(middle)
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[Math.floor(middle)] ?? 0);
  return {
    count: sorted.length,
    median,
    p75: at(0.75) ?? 0,
    p90: at(0.9) ?? 0,
    max: sorted.at(-1) ?? 0,
  };
}
