import {
  browserCount,
  checkFirstPage,
  commandOutput,
  type FirstPageTools,
  firstPageWithin,
  type Listed,
  onWindowsCi,
} from "../processes.js";
import { workflowCommand } from "../workflow-commands.js";
import { expect, firstPagesOfThisWorker, test } from "./test.js";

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
    "export-msedge's browser opened no page within 0.05 s, before any test (#2563). " +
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

test("says the processes couldn't be listed, never that none was running, when the listing fails", async () => {
  const { fake, reported } = tools([]);
  await expect(firstPageWithin(never(), options(fake))).rejects.toThrow(
    "export-msedge's browser opened no page within 0.05 s, before any test (#2563). " +
      "Which of WebKit's processes were still running isn't known: the processes couldn't be listed.",
  );
  expect(reported[0]).not.toContain("none");
  expect(browserCount([])).toBe("the processes couldn't be listed");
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
      at(
        3,
        1,
        "/…/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent",
      ),
      at(4, 0, "chrome.exe"),
      at(5, 0, "headless_shell"),
      at(6, 0, "firefox.exe"),
    ]),
  ).toBe("WebKit 1, Playwright.exe 2, Edge 0, Chromium 2, Firefox 1");
});

test("takes Windows CI to be Windows with CI's variable set", () => {
  expect(onWindowsCi("win32", "true")).toBe(true);
  expect(onWindowsCi("win32", undefined)).toBe(false);
  expect(onWindowsCi("win32", "")).toBe(false);
  expect(onWindowsCi("linux", "true")).toBe(false);
  expect(onWindowsCi("darwin", "true")).toBe(false);
});

test("opens Edge's first page in a real browser, and counts the processes on Windows CI only", async ({
  browser,
}) => {
  const contexts = browser.contexts().length;
  // Each context the check opens, counted: a first page is opened, not only answered for.
  let opened = 0;
  const newContext = browser.newContext.bind(browser);
  browser.newContext = (...args) => {
    opened += 1;
    return newContext(...args);
  };
  try {
    const onCi = tools();
    await expect(
      checkFirstPage(browser, {
        name: "export-msedge",
        edge: true,
        onCi: true,
        limitMs: 20_000,
        tools: onCi.fake,
      }),
    ).resolves.toBe("about:blank");
    expect(opened).toBe(1);
    expect(onCi.reported).toEqual([
      "export-msedge's browser launched (#2563); the browsers' processes running: WebKit 1, Playwright.exe 1, Edge 2, Chromium 0, Firefox 0.",
    ]);

    const elsewhere = tools();
    await expect(
      checkFirstPage(browser, {
        name: "export-webkit",
        edge: false,
        onCi: false,
        limitMs: 20_000,
        tools: elsewhere.fake,
      }),
    ).resolves.toBeUndefined();
    expect(opened).toBe(1);
    expect([elsewhere.reported, elsewhere.listings()]).toEqual([[], 0]);
  } finally {
    browser.newContext = newContext;
  }
  // The first page's context is closed: only the test's own is left.
  expect(browser.contexts()).toHaveLength(contexts);
});

test("applies the limit to Edge's first page in a real browser, closing nothing it didn't open", async ({
  browser,
}) => {
  const newContext = browser.newContext.bind(browser);
  // A first page that never comes, as Edge's didn't: its context never opens.
  browser.newContext = never;
  try {
    const { fake, summaries } = tools();
    await expect(
      checkFirstPage(browser, { ...options(fake), edge: true, onCi: false }),
    ).rejects.toThrow("export-msedge's browser opened no page within 0.05 s, before any test");
    expect(summaries).toHaveLength(1);
  } finally {
    browser.newContext = newContext;
  }
});

test("gives no lines from a listing stopped for taking too long, and keeps a full one that ends with an error", async () => {
  const printsThenHangs =
    "console.log('201,1,,WebKitWebProcess.exe'); setInterval(() => {}, 1000);";
  await expect(
    commandOutput(process.execPath, ["-e", printsThenHangs], 1_000),
  ).resolves.toMatchObject({ text: "" });
  const printsThenFails = "console.log('201,1,,WebKitWebProcess.exe'); process.exitCode = 3;";
  const { text } = await commandOutput(process.execPath, ["-e", printsThenFails]);
  expect(text.trim()).toBe("201,1,,WebKitWebProcess.exe");
});

test("checks each worker's browser as it launches, before any test: Edge's first page only", () => {
  const edge = test.info().project.use.channel === "msedge";
  expect(firstPagesOfThisWorker()).toEqual([edge ? "about:blank" : undefined]);
});

test("escapes a warning's title and message as GitHub's workflow commands need", () => {
  expect(workflowCommand("warning", "a: b, c%", "100%\r\nmore")).toBe(
    "::warning title=a%3A b%2C c%25::100%25%0D%0Amore",
  );
});
