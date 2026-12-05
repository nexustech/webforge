import { test as base, expect } from "@playwright/test";
import { addNoMotionSheet, NO_MOTION_SITE_SHEET } from "../no-motion.js";
import {
  failureReport,
  machineTcp,
  TCP_READ_LIMIT_MS,
  watchFailedRequests,
} from "./failure-report.js";

/** The exported site's tests' options (#1493). */
type MotionOptions = {
  /**
   * Whether pages move as visitors see them. Off by default: with reduced motion (the projects'
   * `reducedMotion`, playwright.config.ts) and the no-motion sheet in every page and frame, so a
   * test never reads the page mid-change. A test about motion itself turns it on, with
   * `test.use({ motion: true, reducedMotion: "no-preference" })` (e2e/README.md).
   */
  readonly motion: boolean;
};

/**
 * Playwright's `test`, with motion off unless a test turns it on (#1493). The exported site's specs
 * import `test` from here, never from `@playwright/test` (biome.json says so).
 */
export const test = base.extend<
  MotionOptions & { readonly noMotion: undefined; readonly failureReport: undefined }
>({
  motion: [false, { option: true }],
  noMotion: [
    async ({ context, motion }, use) => {
      if (!motion) await context.addInitScript(addNoMotionSheet, NO_MOTION_SITE_SHEET);
      await use(undefined);
    },
    { auto: true },
  ],
  // A test that fails says which of the site's requests failed, and on Windows how the machine's
  // TCP connections stood (#1892), attached and in its output: no one need open its trace. Its own
  // timeout, apart from the test's, covers the reading (at most TCP_READ_LIMIT_MS, #1953) after a
  // test that failed late or timed out.
  failureReport: [
    async ({ context }, use, testInfo) => {
      const failed = watchFailedRequests(context);
      await use(undefined);
      if (testInfo.status === testInfo.expectedStatus) return;
      const report = failureReport(failed, await machineTcp());
      await testInfo.attach("failed requests and connections", {
        body: report,
        contentType: "text/plain",
      });
      console.log(`${testInfo.title}:\n${report}`);
    },
    { auto: true, timeout: TCP_READ_LIMIT_MS + 15_000 },
  ],
});

export { expect };
