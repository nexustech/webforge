import { browserProcesses, type CloseWithinTools, closeWithin, type Listed } from "../processes.js";
import { expect, test } from "./test.js";

// A browser that doesn't close (#2043, #2329): its processes as recorded before it closed are ended,
// each only if it's still the same process, and the worker goes on. Fakes stand in for the system's
// process list and taskkill, as no browser here is made to hang.

const WORKER = 100;
const at = (id: number, parent: number, name: string, started = "2026-12-11T04:57:33") =>
  ({ id, parent, name, started }) satisfies Listed;

/** The worker's processes: WebKit's, with its web and network processes, and a test's server. */
const TREE: readonly Listed[] = [
  at(WORKER, 1, "node.exe"),
  at(200, WORKER, "Playwright.exe"),
  at(201, 200, "WebKitWebProcess.exe"),
  at(202, 200, "WebKitNetworkProcess.exe"),
  at(300, WORKER, "node.exe"),
];

/** A close that never ends, as WebKit's didn't in job 149747757217. */
const never = () => new Promise<never>(() => {});

/** Fake tools: `now` as the system's list after the limit, and what was ended and reported. */
function tools(now: readonly Listed[]) {
  const ended: number[] = [];
  const reported: string[] = [];
  const listed: number[] = [];
  const fake: CloseWithinTools = {
    list: async () => {
      listed.push(now.length);
      return now;
    },
    kill: async (id) => {
      ended.push(id);
    },
    report: (line) => reported.push(line),
  };
  return { fake, ended, reported, listed };
}

test("records the browser's processes only, never the worker's other children", () => {
  expect(browserProcesses(TREE, WORKER).map((each) => each.id)).toEqual([200, 201, 202]);
  // macOS' ps lists each by its whole path.
  const mac = [
    at(WORKER, 1, "/opt/homebrew/bin/node"),
    at(
      400,
      WORKER,
      "/Users/runner/Library/Caches/ms-playwright/webkit-2370/Playwright.app/Contents/MacOS/Playwright",
    ),
    at(
      401,
      400,
      "/System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent",
    ),
    at(500, WORKER, "/opt/homebrew/bin/node"),
  ];
  expect(browserProcesses(mac, WORKER).map((each) => each.id)).toEqual([400, 401]);
});

test("ends each recorded process still running as itself when the close doesn't end, and goes on", async () => {
  // By the limit: Playwright.exe gone, its web process still running orphaned, and its network
  // process's id taken by another process since.
  const now = [
    at(WORKER, 1, "node.exe"),
    at(201, 4, "WebKitWebProcess.exe"),
    at(202, 4, "WebKitNetworkProcess.exe", "2026-12-11T05:00:01"),
    at(300, WORKER, "node.exe"),
  ];
  const { fake, ended, reported } = tools(now);
  const started = Date.now();

  const outcome = await closeWithin(never(), browserProcesses(TREE, WORKER), {
    name: "export-webkit",
    limitMs: 50,
    afterMs: 50,
    worker: WORKER,
    tools: fake,
  });

  expect(outcome).toBe("ended");
  expect(ended).toEqual([201]);
  expect(reported).toEqual([
    "export-webkit's browser didn't close within 0.05 s (#2329): ended WebKitWebProcess.exe (201); gone, or their ids taken since: Playwright.exe (200), WebKitNetworkProcess.exe (202).",
  ]);
  // The limit and the wait after it, not the close's own time, which never comes.
  expect(Date.now() - started).toBeLessThan(5_000);
});

test("ends nothing and says nothing when the browser closes in time", async () => {
  const { fake, ended, reported, listed } = tools(TREE);

  const outcome = await closeWithin(Promise.resolve(), browserProcesses(TREE, WORKER), {
    name: "export-webkit",
    limitMs: 1_000,
    afterMs: 1_000,
    worker: WORKER,
    tools: fake,
  });

  expect(outcome).toBe("closed");
  expect([ended, reported, listed]).toEqual([[], [], []]);
});

test("ends only the top of what's still running, which ends what's under it", async () => {
  // The whole browser still running: ending Playwright.exe ends its web and network processes, so
  // their ids, which may be anyone's by then, are never ended on their own.
  const { fake, ended, reported } = tools(TREE);

  await closeWithin(never(), browserProcesses(TREE, WORKER), {
    name: "export-webkit",
    limitMs: 50,
    afterMs: 50,
    worker: WORKER,
    tools: fake,
  });

  expect(ended).toEqual([200]);
  expect(reported).toEqual([
    "export-webkit's browser didn't close within 0.05 s (#2329): ended Playwright.exe (200), with the 2 under them.",
  ]);
});

test("ends the browser's processes as they are now when the listing before the close failed", async () => {
  // Nothing recorded (the system didn't list in time), so it goes by the listing after the limit.
  const { fake, ended } = tools(TREE);

  await closeWithin(never(), [], {
    name: "export-webkit",
    limitMs: 50,
    afterMs: 50,
    worker: WORKER,
    tools: fake,
  });

  expect(ended).toEqual([200]);
});

test("skips a recorded process whose id and start time are another process's now", async () => {
  // POSIX start times are whole seconds: the name tells a reused id apart too.
  const now = [at(WORKER, 1, "node.exe"), at(201, 4, "svchost.exe")];
  const { fake, ended, reported } = tools(now);

  await closeWithin(never(), [at(201, 200, "WebKitWebProcess.exe")], {
    name: "export-webkit",
    limitMs: 50,
    afterMs: 50,
    worker: WORKER,
    tools: fake,
  });

  expect(ended).toEqual([]);
  expect(reported).toEqual([
    "export-webkit's browser didn't close within 0.05 s (#2329): ended none; gone, or their ids taken since: WebKitWebProcess.exe (201).",
  ]);
});
