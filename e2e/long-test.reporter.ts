import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { longTestLine } from "@webforge/test-run/long-test";

/**
 * Names, in CI's log, each test that took half of its own limit or more (#3084), for the weekly look
 * back (`pnpm e2e-durations --check`). The limit is the one it ended with, raised in its body or not.
 */
// Playwright loads a reporter as its module's default export, as `stall-watch.reporter.ts` says.
export default class LongTests implements Reporter {
  onTestEnd(test: TestCase, result: TestResult): void {
    const line = longTestLine(
      test.titlePath().filter(Boolean).join(" › "),
      result.duration,
      test.timeout,
    );
    if (line !== undefined) process.stdout.write(`${line}\n`);
  }
}
