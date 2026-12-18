import {
  browserCount,
  type FirstPageTools,
  firstPageWithin,
  type Listed,
  onWindowsCi,
} from "../processes.js";
import { expect, test } from "./test.js";

// A worker's browser opens a first page within its limit, before any test, or the job says what was
// running and fails (#2563): once, on Windows CI, Edge's first page never came after a launch slow
// from its start. Fakes stand in for the system's process list, the job's output and its summary, as
// no browser here is made to hang.

const at = (id: number, parent: number, name: string, started = "2026-12-17T16:21:17.9+00:00") =>
  ({ id, parent, name, started }) satisfies Listed;

/** The machine as Edge's first page hangs: a WebKit web process left running, and Edge's own. */
const LISTED: readonly Listed[] = [
  at(100, 1, "node.exe"),
  at(201, 1, "WebKitWebProcess.exe"),
  at(202, 1, "Playwright.exe", ""),
  at(300, 100, "msedge.exe", "2026-12-17T16:21:18.7+00:00"),
  at(301, 300, "msedge.exe", "2026-12-17T16:21:18.8+00:00"),
  at(400, 1, "conhost.exe"),
];

/** A first page that never comes, as Edge's didn't in run 50097995472. */
const never = () => new Promise<never>(() => {});

/** Fake tools: the system's list, and what was listed, reported and added to the summary. */
function tools(listed: readonly Listed[] = LISTED) {
  const reported: string[] = [];
  const summaries: string[] = [];
  let listings = 0;
  const fake: FirstPageTools = {
    list: async () => {
      listings += 1;
      return listed;
    },
    report: (line) => reported.push(line),
    summary: (markdown) => summaries.push(markdown),
  };
  return { fake, reported, summaries, listings: () => listings };
}

const options = (fake: FirstPageTools) => ({ name: "export-msedge", limitMs: 50, tools: fake });

test("says nothing and lists nothing when the first page comes in time", async () => {
  const { fake, reported, summaries, listings } = tools();
  await firstPageWithin(Promise.resolve(), options(fake));
  expect([reported, summaries, listings()]).toEqual([[], [], 0]);
});

test("fails with what's running, warned on the job and in its summary, when the first page doesn't come", async () => {
  const { fake, reported, summaries } = tools();
  const failed = firstPageWithin(never(), options(fake));
  await expect(failed).rejects.toThrow(
    "export-msedge's browser opened no page within 0.05 s of its launch, before any test (#2563). " +
      "WebKit's processes and Playwright.exe still running: " +
      "WebKitWebProcess.exe (201, started 2026-12-17T16:21:17.9+00:00), Playwright.exe (202, started when, unknown). " +
      "Its browsers' processes: WebKit 1, Playwright.exe 1, Edge 2, Chromium 0, Firefox 0.",
  );
  expect(reported).toHaveLength(1);
  expect(reported[0]).toMatch(
    /^::warning title=export-msedge's first page didn't come \(#2563\)::export-msedge's browser opened no page within 0\.05 s.*Edge 2, Chromium 0, Firefox 0\.$/,
  );
  expect(summaries).toHaveLength(1);
  expect(summaries[0]).toMatch(
    /^### export-msedge's first page didn't come \(#2563\)\n\nexport-msedge's browser opened no page.*WebKitWebProcess\.exe \(201/s,
  );
});

test("says none of WebKit's processes was running when none was", async () => {
  const { fake } = tools(LISTED.filter((each) => each.name.startsWith("msedge")));
  await expect(firstPageWithin(never(), options(fake))).rejects.toThrow(
    "WebKit's processes and Playwright.exe still running: none.",
  );
});

test("fails with the first page's own error when it fails rather than hangs, listing nothing", async () => {
  const { fake, reported, listings } = tools();
  await expect(
    firstPageWithin(Promise.reject(new Error("Target page, context or browser has been closed")), {
      ...options(fake),
      limitMs: 5_000,
    }),
  ).rejects.toThrow("Target page, context or browser has been closed");
  expect([reported, listings()]).toEqual([[], 0]);
});

test("counts the browsers' processes by kind, from Windows' names or macOS' paths", () => {
  expect(browserCount(LISTED)).toBe("WebKit 1, Playwright.exe 1, Edge 2, Chromium 0, Firefox 0");
  expect(
    browserCount([
      at(1, 0, "/Users/runner/Library/Caches/ms-playwright/webkit-2200/pw_run.sh"),
      at(2, 1, "/…/Playwright.app/Contents/MacOS/Playwright"),
      at(3, 1, "/…/WebKit.framework/Versions/A/XPCServices/WebKitWebProcess"),
      at(4, 0, "chrome.exe"),
      at(5, 0, "headless_shell"),
      at(6, 0, "firefox.exe"),
    ]),
  ).toBe("WebKit 1, Playwright.exe 2, Edge 0, Chromium 2, Firefox 1");
});

test("counts each launch's processes on Windows CI only", () => {
  expect(onWindowsCi("win32", "true")).toBe(true);
  expect(onWindowsCi("win32", undefined)).toBe(false);
  expect(onWindowsCi("win32", "")).toBe(false);
  expect(onWindowsCi("linux", "true")).toBe(false);
  expect(onWindowsCi("darwin", "true")).toBe(false);
});
