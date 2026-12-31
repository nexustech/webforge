import { afterEach, expect, it, vi } from "vitest";
import type { TestCase } from "vitest/node";
import { scaledTestTimeout } from "./index.js";
import LongTests from "./long-test.reporter.js";

afterEach(() => vi.restoreAllMocks());

/** The stand-in project's limit for a test, as a real one's is: scaled to the run. */
const LIMIT = scaledTestTimeout(60_000);

/** A test that took `duration`, with `timeout` of its own, in a project whose tests have LIMIT. */
const ended = (duration: number | undefined, timeout?: number) =>
  ({
    fullName: "a > b",
    module: { relativeModuleId: "src/a.test.ts" },
    project: { config: { testTimeout: LIMIT } },
    options: { timeout },
    diagnostic: () => (duration === undefined ? undefined : { duration }),
  }) as unknown as TestCase;

it("names a test that took half of its own limit, or of its project's (#3084)", () => {
  const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  const reporter = new LongTests();
  reporter.onTestCaseResult(ended(LIMIT * 0.6));
  reporter.onTestCaseResult(ended(LIMIT * 0.6, LIMIT * 2));
  // A skipped test has no time.
  reporter.onTestCaseResult(ended(undefined));
  reporter.onTestCaseResult(ended(LIMIT * 1.2, LIMIT * 2));
  const seconds = (ms: number) => Math.round(ms / 100) / 10;
  const said = (took: number, limit: number) => [
    `Long test: ${seconds(took)} s of its ${seconds(limit)} s limit: src/a.test.ts › a > b\n`,
  ];
  expect(write.mock.calls).toEqual([said(LIMIT * 0.6, LIMIT), said(LIMIT * 1.2, LIMIT * 2)]);
});
