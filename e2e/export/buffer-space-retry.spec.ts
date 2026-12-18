import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  bufferSpaceFailure,
  NO_BUFFER_SPACE,
  noteRetryCause,
  RETRY_NOTICE_TITLE,
  retryCause,
  retryNotice,
} from "./buffer-space-retry.js";
import { THEMED_SITE_DIR } from "./exported-site.js";
import { siteRequestFailure } from "./failure-report.js";
import { expect, test } from "./test.js";

// The one failure an exported-site test runs again for (#1892; product owner, 6 Dec 2026): the
// site's server refusing a request with net::ERR_NO_BUFFER_SPACE. The failures are written as
// watchFailedRequests writes them, so a change to that form shows here.

const SERVED = "http://127.0.0.1:50123";

test("allows a retry only for the site's server refusing a request for want of buffer space", () => {
  const refused = siteRequestFailure(`${SERVED}/assets/img/hero-640.webp`, NO_BUFFER_SPACE);
  const others = [
    siteRequestFailure(`${SERVED}/assets/js/webforge.0123abcd.js`, "net::ERR_FAILED"),
    siteRequestFailure(`${SERVED}/about.html`, "net::ERR_CONNECTION_RESET"),
    siteRequestFailure(pathToFileURL(join(THEMED_SITE_DIR, "index.html")).href, NO_BUFFER_SPACE),
    siteRequestFailure("https://www.googletagmanager.com/gtag/js", NO_BUFFER_SPACE),
  ].filter((failure) => failure !== undefined);

  expect(bufferSpaceFailure(others)).toBeUndefined();
  expect(bufferSpaceFailure([...others, refused].filter((failure) => failure !== undefined))).toBe(
    `/assets/img/hero-640.webp ${NO_BUFFER_SPACE}`,
  );
});

test("a retry runs only after its first run noted the cause, per test and per repeat", () => {
  const outputDir = mkdtempSync(join(tmpdir(), "buffer-space-retry-"));
  try {
    const first = { testId: "abc123-first", repeatEachIndex: 0, project: { outputDir } };
    const repeat = { ...first, repeatEachIndex: 1 };
    const other = { ...first, testId: "abc123-other" };
    expect(retryCause(first)).toBeUndefined();

    noteRetryCause(first, `/index.html ${NO_BUFFER_SPACE}`);

    expect(retryCause(first)).toBe(`/index.html ${NO_BUFFER_SPACE}`);
    expect(retryCause(repeat)).toBeUndefined();
    expect(retryCause(other)).toBeUndefined();
  } finally {
    rmSync(outputDir, { recursive: true, force: true });
  }
});

test("writes each retry as one notice line on the CI job, its percents and lines escaped", () => {
  expect(retryNotice("consent-served.spec.ts › Cookie settings", "/a%b.js\nnet::X")).toBe(
    `::notice title=${RETRY_NOTICE_TITLE}::consent-served.spec.ts › Cookie settings: /a%25b.js%0Anet::X`,
  );
});
