import type { Reporter, TestCase } from "vitest/node";
import { longTestLine } from "./long-test.js";

/**
 * Names, in CI's log, each unit test that took half of its own limit or more (#3084), for the
 * weekly look back. Asked for on the command line (`ci.yml`), beside the reporters it names.
 */
// Vitest loads a reporter as its module's default export (biome.json lets `*.reporter.ts` have one).
export default class LongTests implements Reporter {
  onTestCaseResult(test: TestCase): void {
    const line = longTestLine(
      `${test.module.relativeModuleId} › ${test.fullName}`,
      test.diagnostic()?.duration ?? 0,
      test.options.timeout ?? test.project.config.testTimeout,
    );
    if (line !== undefined) process.stdout.write(`${line}\n`);
  }
}
