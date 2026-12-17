import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  browserProcesses,
  type CloseWithinTools,
  closeWithin,
  endsOrphansOn,
  type Listed,
  orphansOf,
  watchForStop,
} from "../processes.js";
import { expect, test } from "./test.js";

// A browser that doesn't close (#2043, #2329, #2563): its processes as recorded before it closed are
// ended, each only if it's still the same process; then, on CI, its orphans; and last, once the
// runner has stopped the worker, the worker. Each step that ends a close says so. Fakes stand in for
// the system's process list, taskkill and the worker's exit, as no browser here is made to hang.

const WORKER = 100;
const at = (id: number, parent: number, name: string, started = "2026-12-11T04:57:33+00:00") =>
  ({ id, parent, name, started }) satisfies Listed;
/** Started after the worker, as an orphan of this run is. */
const LATER = "2026-12-11T05:00:00+00:00";

/** The worker's processes: WebKit's, with its web and network processes, and a test's server. */
const TREE: readonly Listed[] = [
  at(WORKER, 1, "node.exe"),
  at(200, WORKER, "Playwright.exe"),
  at(201, 200, "WebKitWebProcess.exe"),
  at(202, 200, "WebKitNetworkProcess.exe"),
  at(300, WORKER, "node.exe"),
];

/** A close that never ends, as WebKit's didn't in job 149747757217 and run 49920566110. */
const never = () => new Promise<never>(() => {});

/** A close that ends once `id` is ended. */
function closesOnKill(id: number) {
  let close = () => {};
  const closing = new Promise<void>((resolve) => {
    close = resolve;
  });
  return { closing, endsOn: (ended: number) => ended === id && close() };
}

/**
 * Fake tools: the system's list after the limit (`now`, or one list per listing, the last kept),
 * whether orphans are ended (as on Windows CI), whether the runner has stopped the worker and whether
 * a test is running, and what was ended, reported
 * and exited.
 */
function tools(
  now: readonly Listed[] | readonly (readonly Listed[])[],
  options: {
    ci?: boolean;
    stopping?: boolean;
    inTest?: boolean;
    onKill?: (id: number) => void;
  } = {},
) {
  const lists = (Array.isArray(now[0]) ? now : [now]) as readonly (readonly Listed[])[];
  const ended: number[] = [];
  const reported: string[] = [];
  const listed: number[] = [];
  let exits = 0;
  const fake: CloseWithinTools = {
    list: async () => {
      const list = lists[Math.min(listed.length, lists.length - 1)] ?? [];
      listed.push(list.length);
      return list;
    },
    kill: async (id) => {
      ended.push(id);
      options.onKill?.(id);
    },
    report: (line) => reported.push(line),
    endsOrphans: options.ci ?? false,
    stopping: () => options.stopping ?? false,
    inTest: () => options.inTest ?? false,
    exit: async () => {
      exits += 1;
    },
  };
  return { fake, ended, reported, listed, exits: () => exits };
}

/** The options every test closes with: limits in milliseconds, Playwright's kill well after them. */
const fast = {
  name: "export-webkit",
  limitMs: 50,
  afterMs: 50,
  playwrightKillMs: 60_000,
  worker: WORKER,
};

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
    at(202, 4, "WebKitNetworkProcess.exe", "2026-12-11T05:00:01+00:00"),
    at(300, WORKER, "node.exe"),
  ];
  const { fake, ended, reported } = tools(now);
  const started = Date.now();

  const outcome = await closeWithin(never(), browserProcesses(TREE, WORKER), {
    ...fast,
    tools: fake,
  });

  expect(outcome).toBe("left to Playwright");
  expect(ended).toEqual([201]);
  expect(reported.slice(0, 1)).toEqual([
    "export-webkit's browser didn't close within 0.05 s (#2329): ended WebKitWebProcess.exe (201); gone, or their ids taken since: Playwright.exe (200), WebKitNetworkProcess.exe (202).",
  ]);
  // The limit and the wait after it, not the close's own time, which never comes.
  expect(Date.now() - started).toBeLessThan(5_000);
});

test("ends nothing and says nothing when the browser closes in time", async () => {
  const { fake, ended, reported, listed } = tools(TREE);

  const outcome = await closeWithin(Promise.resolve(), browserProcesses(TREE, WORKER), {
    ...fast,
    limitMs: 1_000,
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
    ...fast,
    tools: fake,
  });

  expect(ended).toEqual([200]);
  expect(reported.slice(0, 1)).toEqual([
    "export-webkit's browser didn't close within 0.05 s (#2329): ended Playwright.exe (200), with the 2 under them.",
  ]);
});

test("ends the browser's processes as they are now when the listing before the close failed", async () => {
  // Nothing recorded (the system didn't list in time), so it goes by the listing after the limit.
  const { fake, ended } = tools(TREE);

  await closeWithin(never(), [], {
    ...fast,
    tools: fake,
  });

  expect(ended).toEqual([200]);
});

test("skips a recorded process whose id and start time are another process's now", async () => {
  // POSIX start times are whole seconds: the name tells a reused id apart too.
  const now = [at(WORKER, 1, "node.exe"), at(201, 4, "svchost.exe")];
  const { fake, ended, reported } = tools(now);

  await closeWithin(never(), [at(201, 200, "WebKitWebProcess.exe")], {
    ...fast,
    tools: fake,
  });

  expect(ended).toEqual([]);
  expect(reported.slice(0, 1)).toEqual([
    "export-webkit's browser didn't close within 0.05 s (#2329): ended none; gone, or their ids taken since: WebKitWebProcess.exe (201).",
  ]);
});

test("says a close that ended past Playwright's own kill, within the limit, ended then", async () => {
  const { fake, ended, reported } = tools(TREE);
  const closing = new Promise((resolve) => setTimeout(resolve, 100));

  const outcome = await closeWithin(closing, browserProcesses(TREE, WORKER), {
    ...fast,
    limitMs: 2_000,
    playwrightKillMs: 50,
    tools: fake,
  });

  expect(outcome).toBe("past Playwright's kill");
  expect(ended).toEqual([]);
  expect(reported).toEqual([
    "export-webkit's browser closed 0 s in, past the 0.05 s at which Playwright kills its process tree: that kill, or the close itself, ended it (#2563).",
  ]);
});

test("says a close that failed within the limit failed, and ends nothing", async () => {
  const { fake, ended, reported } = tools(TREE);

  const outcome = await closeWithin(
    Promise.reject(new Error("Target page, context or browser has been closed")),
    browserProcesses(TREE, WORKER),
    { ...fast, limitMs: 2_000, tools: fake },
  );

  expect(outcome).toBe("failed");
  expect(ended).toEqual([]);
  expect(reported).toEqual([
    "export-webkit's browser's close failed 0 s in (#2563): Target page, context or browser has been closed",
  ]);
});

test("says the close limit ended a close that ended once its processes were", async () => {
  const { closing, endsOn } = closesOnKill(200);
  const { fake, reported } = tools(TREE, { onKill: endsOn });

  const outcome = await closeWithin(closing, browserProcesses(TREE, WORKER), {
    ...fast,
    afterMs: 2_000,
    tools: fake,
  });

  expect(outcome).toBe("after the limit");
  expect(reported.at(-1)).toBe(
    "export-webkit's browser closed once the close limit ended its processes (#2563).",
  );
});

/**
 * After the limit's step, as run 49920566110's was: the browser's first process gone, and a web
 * process of its, started since the worker, left with no parent running.
 */
const ORPHANED: readonly Listed[] = [
  at(WORKER, 1, "node.exe"),
  at(300, WORKER, "node.exe"),
  at(205, 200, "WebKitWebProcess.exe", LATER),
  at(206, 205, "WebKitWebProcess.exe", LATER),
];

test("ends the browser's orphans on Windows CI, the top of them only, and says they ended the close", async () => {
  const { closing, endsOn } = closesOnKill(205);
  const { fake, ended, reported, exits } = tools([TREE, ORPHANED], {
    ci: true,
    stopping: true,
    onKill: endsOn,
  });

  const outcome = await closeWithin(closing, browserProcesses(TREE, WORKER), {
    ...fast,
    afterMs: 500,
    tools: fake,
  });

  expect(outcome).toBe("after the orphans");
  expect(ended).toEqual([200, 205]);
  expect(reported.slice(1)).toEqual([
    "export-webkit's browser still hadn't closed: ended its orphans, started since the worker with no parent running: WebKitWebProcess.exe (205), WebKitWebProcess.exe (206) (#2563).",
    "export-webkit's browser closed once its orphans were ended (#2563).",
  ]);
  expect(exits()).toBe(0);
});

test("only says which orphans it would end off Windows CI, where they may be the person's", async () => {
  const { fake, ended, reported } = tools([TREE, ORPHANED]);

  await closeWithin(never(), browserProcesses(TREE, WORKER), { ...fast, tools: fake });

  expect(ended).toEqual([200]);
  expect(reported[1]).toBe(
    "export-webkit's browser still hadn't closed: on Windows CI its orphans would be ended, here they're left: WebKitWebProcess.exe (205), WebKitWebProcess.exe (206) (#2563).",
  );
});

test("never takes a helper under the browser, such as conhost.exe, as an orphan of its", async () => {
  // Recorded under WebKit, as run 49920566110's conhost.exe (2608) was; one started since, orphaned.
  const recorded = [...browserProcesses(TREE, WORKER), at(203, 200, "conhost.exe")];
  const { fake, ended, reported } = tools(
    [TREE, [at(WORKER, 1, "node.exe"), at(207, 4, "conhost.exe", LATER)]],
    { ci: true },
  );

  await closeWithin(never(), recorded, { ...fast, tools: fake });

  expect(ended).toEqual([200]);
  expect(reported.join("\n")).not.toContain("orphans");
});

test("takes as orphans only processes named as the browser's, started since the worker, with no parent running", () => {
  const worker = at(WORKER, 1, "node.exe");
  const names = new Set(["Playwright.exe", "WebKitWebProcess.exe"]);
  const listed = [
    worker,
    // Its parent gone: an orphan.
    at(205, 200, "WebKitWebProcess.exe", LATER),
    // Started before the worker: another run's, or the person's own.
    at(207, 200, "WebKitWebProcess.exe"),
    // Not a name the browser ran.
    at(208, 200, "msedge.exe", LATER),
    // Its parent running, and started before it.
    at(209, WORKER, "Playwright.exe", LATER),
    at(210, 209, "WebKitWebProcess.exe", LATER),
    // No start time: never taken.
    at(211, 200, "WebKitWebProcess.exe", ""),
  ];

  expect(orphansOf(listed, worker, names).map((each) => each.id)).toEqual([205]);
});

test("takes a process as an orphan when its parent's id is another, later process's now", () => {
  // Windows gives a gone process's id to another within seconds: 200 is now an svchost.exe
  // started after the web process it was the parent of.
  const worker = at(WORKER, 1, "node.exe");
  const listed = [
    worker,
    at(200, 4, "svchost.exe", "2026-12-11T05:00:09+00:00"),
    at(205, 200, "WebKitWebProcess.exe", "2026-12-11T05:00:00.1234567+00:00"),
  ];

  expect(
    orphansOf(listed, worker, new Set(["WebKitWebProcess.exe"])).map((each) => each.id),
  ).toEqual([205]);
});

test("ends the worker with a warning on the job once the runner has stopped it and nothing ended the close", async () => {
  const still = [...ORPHANED, at(400, 399, "WebKitGPUProcess.exe", LATER)];
  const { fake, reported, exits } = tools([TREE, ORPHANED, still], { ci: true, stopping: true });

  const outcome = await closeWithin(never(), browserProcesses(TREE, WORKER), {
    ...fast,
    tools: fake,
  });

  expect(outcome).toBe("gave up");
  expect(exits()).toBe(1);
  const warning = reported.at(-1) ?? "";
  expect(warning).toMatch(
    /^::warning title=export-webkit's browser didn't close \(#2563\)::export-webkit's browser still hadn't closed \d+ s in, so the worker ends, as the runner has stopped it, and the run goes on\. /,
  );
  expect(warning).toContain(
    "Still running of what was ended: WebKitWebProcess.exe (205), WebKitWebProcess.exe (206). Started since the worker with no parent running: WebKitWebProcess.exe (205), WebKitWebProcess.exe (206), WebKitGPUProcess.exe (400).",
  );
});

test("never ends the worker before the runner has stopped it: its close is left to Playwright", async () => {
  const { fake, reported, exits } = tools([TREE, ORPHANED], { ci: true });

  const outcome = await closeWithin(never(), browserProcesses(TREE, WORKER), {
    ...fast,
    tools: fake,
  });

  expect(outcome).toBe("left to Playwright");
  expect(exits()).toBe(0);
  expect(reported.at(-1)).toBe(
    "export-webkit's browser still hadn't closed, and the runner hasn't stopped this worker: its close is left to Playwright, and the stall watch (#2043) (#2563).",
  );
});

test("never ends the worker when the runner stopped it mid-test: that test's result and trace come first", async () => {
  // The global timeout or an interrupt: the stop ends the running test, whose after-hooks tear the
  // worker's fixtures down inside it, before its result and trace are sent.
  const { fake, reported, exits } = tools([TREE, ORPHANED], {
    ci: true,
    stopping: true,
    inTest: true,
  });

  const outcome = await closeWithin(never(), browserProcesses(TREE, WORKER), {
    ...fast,
    tools: fake,
  });

  expect(outcome).toBe("left to Playwright");
  expect(exits()).toBe(0);
  expect(reported.at(-1)).toBe(
    "export-webkit's browser still hadn't closed, and the runner stopped this worker mid-test: that test's result and trace come first, so its close is left to Playwright, and the stall watch (#2043) (#2563).",
  );
});

test("ends orphans on Windows CI only", () => {
  expect(endsOrphansOn("win32", "true")).toBe(true);
  expect(endsOrphansOn("win32", undefined)).toBe(false);
  expect(endsOrphansOn("win32", "")).toBe(false);
  expect(endsOrphansOn("linux", "true")).toBe(false);
  expect(endsOrphansOn("darwin", "true")).toBe(false);
});

test("the installed Playwright still stops a worker with __stop__ and expects it to exit after", () => {
  // watchForStop and the give-up rest on these: a version that renames the message, or reports a
  // stopped worker's exit as unexpected, fails here rather than turning the give-up off unseen.
  const playwright = dirname(
    createRequire(createRequire(import.meta.url).resolve("@playwright/test/package.json")).resolve(
      "playwright/package.json",
    ),
  );
  const worker = readFileSync(join(playwright, "lib", "common", "index.js"), "utf8");
  const runner = readFileSync(join(playwright, "lib", "runner", "index.js"), "utf8");
  expect(worker).toContain('message.method === "__stop__"');
  expect(worker).toContain('process.on("disconnect"');
  expect(runner).toContain("unexpectedly: !this._didSendStop");
});

test("knows the runner has stopped the worker from its stop message, or from losing the runner", () => {
  const runner = new EventEmitter();
  const stopping = watchForStop(runner as unknown as NodeJS.Process);
  runner.emit("message", { method: "__dispatch__" });
  runner.emit("message", "__stop__");
  expect(stopping()).toBe(false);
  runner.emit("message", { method: "__stop__" });
  expect(stopping()).toBe(true);

  const lost = new EventEmitter();
  const lostStopping = watchForStop(lost as unknown as NodeJS.Process);
  lost.emit("disconnect");
  expect(lostStopping()).toBe(true);
});
