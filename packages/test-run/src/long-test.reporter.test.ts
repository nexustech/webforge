import { afterEach, expect, it, vi } from "vitest";
import type { TestCase } from "vitest/node";
import LongTests from "./long-test.reporter.js";

afterEach(() => vi.restoreAllMocks());

/** A test that took `duration`, with `timeout` of its own, in a project whose tests have 60 s. */
const ended = (duration: number | undefined, timeout?: number) =>
  ({
    fullName: "a > b",
    module: { relativeModuleId: "src/a.test.ts" },
    project: { config: { testTimeout: 60_000 } },
    options: { timeout },
    diagnostic: () => (duration === undefined ? undefined : { duration }),
  }) as unknown as TestCase;

it("names a test that took half of its own limit, or of its project's (#3084)", () => {
  const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  const reporter = new LongTests();
  reporter.onTestCaseResult(ended(40_000));
  reporter.onTestCaseResult(ended(40_000, 120_000));
  // A skipped test has no time.
  reporter.onTestCaseResult(ended(undefined));
  reporter.onTestCaseResult(ended(70_000, 120_000));
  expect(write.mock.calls).toEqual([
    ["Long test: 40 s of its 60 s limit: src/a.test.ts › a > b\n"],
    ["Long test: 70 s of its 120 s limit: src/a.test.ts › a > b\n"],
  ]);
});
