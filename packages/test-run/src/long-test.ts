// The line CI's logs carry for a test that took much of its own limit (#3084): written by the
// Vitest and Playwright reporters, and read by `pnpm e2e-durations --check` for the weekly look back.
// It imports nothing, so that both reporters and a script Node runs directly can take it.

/** The share of its own limit from which a test is named. */
const LONG = 0.5;

/** A test that took much of its limit. */
export type LongTest = {
  readonly title: string;
  readonly seconds: number;
  /** Its own limit, in seconds. */
  readonly limit: number;
};

const START = "Long test: ";

/**
 * The line for a test called `title` that took `ms` of its limit of `limitMs`, or `undefined` for
 * one under half of it, and for one with no limit (0).
 */
export function longTestLine(title: string, ms: number, limitMs: number): string | undefined {
  if (limitMs <= 0 || ms < limitMs * LONG) return undefined;
  const seconds = (value: number) => Math.round(value / 100) / 10;
  // On one line, whatever the title holds.
  return `${START}${seconds(ms)} s of its ${seconds(limitMs)} s limit: ${title.replace(/\s+/g, " ")}`;
}

/** The long test `line` names, as {@link longTestLine} writes it, or `undefined`. */
export function readLongTest(line: string): LongTest | undefined {
  const found = /^Long test: ([\d.]+) s of its ([\d.]+) s limit: (.+)$/.exec(line.trim());
  if (found === null) return undefined;
  const [, seconds, limit, title = ""] = found;
  return { title, seconds: Number(seconds), limit: Number(limit) };
}
