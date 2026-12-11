import { afterEach } from "vitest";
import { setLogSink } from "./log.js";

// What main's tests of "never logged" share (#2357): a marker put where a sign-in goes, and the
// lines logged while a test runs, so a test can show the marker reached none of them.

/** A value a test puts in a password, a token or an error, and then looks for everywhere. */
export const MARKER = "test-only-marker-9f3c2a";

/** Every line logged from now until the test ends. */
export function loggedLines(): string[] {
  const lines: string[] = [];
  setLogSink((_level, line) => lines.push(line));
  return lines;
}

afterEach(() => {
  setLogSink();
});
