import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { workflowCommand } from "@webforge/test-run/workflow-commands";

// The one failure an exported-site test is run again for (#1892; product owner, 6 Dec 2026): a
// request to the site's own server on this computer refused with net::ERR_NO_BUFFER_SPACE, which
// Windows runners give now and then (WSAENOBUFS) with a few dozen connections open. Any other error,
// a 404 or a page error fails the test as before, and so does a second failure. Chromium and Edge's
// projects allow one retry (playwright.config.ts); the fixture in test.ts refuses it unless the run
// before it left a note of that error here. Each retry is a notice on the CI job, for the Monday
// look back to count (docs/weekly-look-back.md).

/** The error Chromium gives for WSAENOBUFS. */
export const NO_BUFFER_SPACE = "net::ERR_NO_BUFFER_SPACE";

/** The title of the notice a retry writes on the CI job, which the look back counts. */
export const RETRY_NOTICE_TITLE = "Ran again on ERR_NO_BUFFER_SPACE (#1892)";

/**
 * The first of `failed` (as `watchFailedRequests` collects them) that a retry is allowed for: a
 * request to the site's server refused for want of buffer space. A served request's failure starts
 * with its path (`/assets/img/hero-640.webp net::ERR_NO_BUFFER_SPACE`); one from disk never does.
 */
export function bufferSpaceFailure(failed: readonly string[]): string | undefined {
  return failed.find(
    (failure) => failure.startsWith("/") && failure.endsWith(` ${NO_BUFFER_SPACE}`),
  );
}

/**
 * What the notes need of Playwright's `TestInfo`: which test, which of its repeats (`--repeat-each`
 * gives each the same id), and its project's output folder.
 */
export type RetryingTest = {
  readonly testId: string;
  readonly repeatEachIndex: number;
  readonly project: { readonly outputDir: string };
};

/** Where a test's first run notes the failure a retry is allowed for. */
function notePath(testInfo: RetryingTest): string {
  const name = `${testInfo.testId}-${testInfo.repeatEachIndex}.txt`;
  return join(testInfo.project.outputDir, "buffer-space-retries", name);
}

/** After a run that failed: notes `failure`, so the retry that follows may run. */
export function noteRetryCause(testInfo: RetryingTest, failure: string): void {
  const path = notePath(testInfo);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, failure);
}

/**
 * Before a retry: the failure the run before it noted, or `undefined` when it noted none, and the
 * retry mustn't run. A first run has nothing to check.
 */
export function retryCause(testInfo: RetryingTest): string | undefined {
  const path = notePath(testInfo);
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

/** The notice on the CI job for a retry: a GitHub Actions workflow command, one line. */
export function retryNotice(title: string, failure: string): string {
  return workflowCommand("notice", RETRY_NOTICE_TITLE, `${title}: ${failure}`);
}
