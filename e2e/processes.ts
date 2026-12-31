import { type ChildProcess, execFile } from "node:child_process";
import type { Browser, Page } from "@playwright/test";
import { shortLimit } from "@webforge/test-run/limits";
import { workflowCommand } from "@webforge/test-run/workflow-commands";
import { appendStepSummary } from "./workflow-commands.js";

/** How `child` stands: "running", or how it ended, as far as Node has seen. */
export function processState(child: ChildProcess): string {
  if (child.exitCode !== null) return `exited with code ${child.exitCode}`;
  if (child.signalCode !== null) return `ended by ${child.signalCode}`;
  return "running";
}

/**
 * One running process: its id, its parent's, its name, and when it started, as the system writes
 * it (empty where it doesn't say), which tells it from a later process given the same id.
 */
export type Listed = {
  readonly id: number;
  readonly parent: number;
  readonly name: string;
  readonly started: string;
};

/** How long listing or ending processes may take. */
const COMMAND_LIMIT_MS = 30_000;

/**
 * Runs `file` with `args`: what it printed, and its own id. A run stopped for taking longer than
 * `limitMs` gives "", never the lines it printed before it was stopped: a part of a list would
 * read as processes not running (#2563). One that ends with an error code keeps what it printed.
 */
export function commandOutput(
  file: string,
  args: readonly string[],
  limitMs = COMMAND_LIMIT_MS,
): Promise<{ text: string; id?: number }> {
  return new Promise((resolve) => {
    const run = execFile(
      file,
      args,
      {
        timeout: shortLimit(limitMs, "a caller's own, COMMAND_LIMIT_MS without one"),
        killSignal: "SIGKILL",
        windowsHide: true,
        // The C locale's dates and names, which `ps`' `lstart` is read as.
        env: { ...process.env, LC_ALL: "C" },
      },
      (error, stdout) =>
        resolve({
          text: error?.killed || error?.signal ? "" : String(stdout),
          ...(run.pid ? { id: run.pid } : {}),
        }),
    );
  });
}

/**
 * The machine's processes (#2043): from Windows' process list, or `ps` elsewhere. Empty if they
 * can't be listed in time. The listing's own process, gone by then, isn't among them.
 */
export async function listProcesses(): Promise<readonly Listed[]> {
  const windows = process.platform === "win32";
  const { text, id: listing } = windows
    ? await commandOutput("powershell.exe", [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId),$($_.ParentProcessId),$(if ($_.CreationDate) { $_.CreationDate.ToString('o') }),$($_.Name)\" }",
      ])
    : // `lstart` is five words: "Thu Dec 11 05:00:00 2026".
      await commandOutput("ps", ["-A", "-o", "pid=,ppid=,lstart=,comm="]);
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (windows) {
        const [id = "", parent = "", started = "", ...name] = line.split(",");
        return { id, parent, started, name: name.join(",") };
      }
      const [id = "", parent = "", ...rest] = line.trim().split(/\s+/);
      return { id, parent, started: rest.slice(0, 5).join(" "), name: rest.slice(5).join(" ") };
    })
    .filter((each) => each.name !== "")
    .map(({ id, parent, started, name }) => ({
      id: Number(id),
      parent: Number(parent),
      started,
      name,
    }))
    .filter((each) => Number.isInteger(each.id) && each.id > 0 && each.id !== listing);
}

/** The processes under `root`, each with how deep it is (0 for its children). */
export function descendants(
  listed: readonly Listed[],
  root: number,
): readonly (Listed & { readonly depth: number })[] {
  const found: (Listed & { readonly depth: number })[] = [];
  const walk = (parent: number, depth: number) => {
    for (const child of listed.filter((each) => each.parent === parent && each.id !== parent)) {
      found.push({ ...child, depth });
      // Windows reuses ids, so a loop is possible: no tree here is this deep.
      if (depth < 8) walk(child.id, depth + 1);
    }
  };
  walk(root, 0);
  return found;
}

/**
 * Ends process `id` and everything under it, by its id, never by name: on this machine the same
 * browser can be the person's own, or another run's. Windows ends the tree itself; elsewhere each
 * process under it is ended, the deepest first.
 */
export async function killTree(id: number, listed?: readonly Listed[]): Promise<void> {
  if (process.platform === "win32") {
    await commandOutput("taskkill", ["/PID", String(id), "/T", "/F"]);
    return;
  }
  const under = descendants(listed ?? (await listProcesses()), id);
  for (const each of [...under].sort((a, b) => b.depth - a.depth)) signal(each.id);
  signal(id);
}

/** Sends SIGKILL to `id`, if it's still there. */
function signal(id: number): void {
  try {
    process.kill(id, "SIGKILL");
  } catch {
    // Already gone.
  }
}

/** WebKit's processes, by the last part of the name the system gives each. */
const WEBKIT_PROCESS = /(?:^|[/])(?:webkit|minibrowser|com\.apple\.webkit)[^/]*$/i;

/** The process Playwright launches WebKit through: `Playwright.exe` on Windows. */
const PLAYWRIGHT_PROCESS = /(?:^|[/])(?:playwright|pw_run)[^/]*$/i;

/** The kinds of browser process {@link browserCount} counts, by the name the system gives each. */
const BROWSER_KINDS: readonly (readonly [string, RegExp])[] = [
  ["WebKit", WEBKIT_PROCESS],
  ["Playwright.exe", PLAYWRIGHT_PROCESS],
  ["Edge", /(?:^|[/])(?:msedge|microsoft edge)[^/]*$/i],
  ["Chromium", /(?:^|[/])(?:chrome|chromium|headless_shell)[^/]*$/i],
  ["Firefox", /(?:^|[/])firefox[^/]*$/i],
];

/**
 * Whether `name` is one of the browsers' processes the export's specs launch (#2329), by the last
 * part of what the system lists: macOS' `ps` gives the whole path
 * (…/Playwright.app/Contents/MacOS/Playwright).
 */
function isBrowserProcess(name: string): boolean {
  return BROWSER_KINDS.some(([, pattern]) => pattern.test(name));
}

/**
 * The browser's processes under `worker` (#2329): each child of the worker named as a browser is
 * (Playwright launches it), with every process under it. Never the worker's other children, such as
 * a test's server. Playwright gives no launched browser's process id, so it's found by its name.
 */
export function browserProcesses(listed: readonly Listed[], worker: number): readonly Listed[] {
  return descendants(listed, worker)
    .filter((each) => each.depth === 0 && isBrowserProcess(each.name))
    .flatMap((root) => [root, ...descendants(listed, root.id)]);
}

/** Resolves `true` once `promise` has settled, or `false` after `ms`. */
const settlesWithin = (promise: Promise<unknown>, ms: number): Promise<boolean> =>
  Promise.race([
    promise.then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms).unref()),
  ]);

/**
 * When a listed process started, in milliseconds, or `undefined` when the system didn't say. Windows
 * gives seven decimals of a second, which JavaScript doesn't read: three are kept.
 */
function startedAt(each: Listed): number | undefined {
  const at = Date.parse(each.started.replace(/(\.\d{3})\d+/, "$1"));
  return Number.isNaN(at) ? undefined : at;
}

/** Whether `was` is still running as itself in `now`: its id, name and start time all the same. */
function stillRunning(was: Listed, now: readonly Listed[]): boolean {
  return now.some(
    (each) => each.id === was.id && each.name === was.name && each.started === was.started,
  );
}

/**
 * The orphans among `listed` (#2563): processes started after `worker` whose parent isn't running,
 * named as one of `names`. A parent is running when a process with its id started before it did
 * (Windows soon gives a gone process's id to another). POSIX gives an orphan to process 1. Windows'
 * tree walks (`taskkill /T`, {@link descendants}) go by parent ids, so neither finds these. Each
 * comes with every process under it, as {@link browserProcesses} gives them.
 */
export function orphansOf(
  listed: readonly Listed[],
  worker: Listed,
  names: ReadonlySet<string>,
): readonly Listed[] {
  const since = startedAt(worker);
  if (since === undefined) return [];
  const tops = listed.filter((each) => {
    const at = startedAt(each);
    if (each.id === worker.id || !names.has(each.name) || at === undefined || at <= since) {
      return false;
    }
    if (each.parent === 1 && process.platform !== "win32") return true;
    const parent = listed.find((other) => other.id === each.parent);
    const parentAt = parent === undefined ? undefined : startedAt(parent);
    return parent === undefined || (parentAt !== undefined && parentAt > at);
  });
  const found = new Map<number, Listed>();
  for (const each of tops.flatMap((top) => [top, ...descendants(listed, top.id)])) {
    found.set(each.id, each);
  }
  return [...found.values()];
}

/**
 * Whether the runner has told this worker to stop (#2563): it sends `__stop__` (playwright 1.64's
 * `common/index.js`), and a lost runner shows as `disconnect`. Watching starts now, and lasts while
 * the worker does. Between projects and at the run's end, the stop comes with no test running,
 * before the worker's fixtures are torn down. A stop that comes mid-test (the global timeout, an
 * interrupt) ends that test, and its fixtures are torn down inside it, as they are after a test
 * fails: its result and trace aren't sent yet, so the worker mustn't end then ({@link
 * CloseWithinTools.inTest}). close-within.spec.ts checks the installed Playwright still sends
 * `__stop__` and expects a worker's exit after it, so a new version can't turn this off unseen.
 */
export function watchForStop(source: Pick<NodeJS.Process, "on"> = process): () => boolean {
  let stopped = false;
  source.on("message", (message: unknown) => {
    if (
      typeof message === "object" &&
      message !== null &&
      "method" in message &&
      message.method === "__stop__"
    ) {
      stopped = true;
    }
  });
  source.on("disconnect", () => {
    stopped = true;
  });
  return () => stopped;
}

/** What {@link closeWithin} lists, ends and reports processes with: the real ones by default. */
export type CloseWithinTools = {
  readonly list: () => Promise<readonly Listed[]>;
  readonly kill: (id: number, listed: readonly Listed[]) => Promise<void>;
  readonly report: (line: string) => void;
  /**
   * Whether orphans are ended (#2563): on Windows CI only, where the stall was seen and no process
   * is the person's own. Elsewhere POSIX gives an orphan to process 1, a model not looked at here.
   */
  readonly endsOrphans: boolean;
  /** Whether the runner has told the worker to stop ({@link watchForStop}). */
  readonly stopping: () => boolean;
  /** Whether a test is running: one stopped mid-test hasn't sent its result and trace yet. */
  readonly inTest: () => boolean;
  /** Ends the worker, once the lines before it have reached the runner. */
  readonly exit: () => Promise<void>;
};

/** Whether `platform`, with CI's variable at `ci`, is Windows CI (#2563). */
export function onWindowsCi(platform: NodeJS.Platform, ci: string | undefined): boolean {
  return platform === "win32" && (ci ?? "") !== "";
}

/**
 * The real tools, for a worker whose stop `stopping` tells ({@link watchForStop}), and which `inTest`
 * tells is in a test (Playwright's `test.info()` answers only in one).
 */
export function systemTools(stopping: () => boolean, inTest: () => boolean): CloseWithinTools {
  return {
    list: listProcesses,
    kill: killTree,
    report: (line) => console.error(line),
    endsOrphans: onWindowsCi(process.platform, process.env.CI),
    stopping,
    inTest,
    exit: async () => {
      // The worker's output reaches the runner by IPC: a moment for the last lines to arrive.
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      process.exit(0);
    },
  };
}

/** How a browser's close ended (#2563): which step, if any, it took. */
export type CloseOutcome =
  | "closed"
  | "failed"
  | "past Playwright's kill"
  | "after the limit"
  | "after the orphans"
  | "gave up"
  | "left to Playwright";

/**
 * Waits up to `limitMs` for `closing`, the browser's close (#2043, #2329, #2563), and then takes
 * these steps in turn while it still hasn't ended, saying on a line which step it ended after:
 * 1. Ended within the limit: a close that failed says so, and one that ended past
 *    `playwrightKillMs` says that Playwright's own kill of its process tree, or the close itself,
 *    ended it (the browser's log, `pw:browser`'s `<kill>`, tells which).
 * 2. Lists the processes again and ends the browser's: each of `recorded` (its processes before it
 *    closed) still running as itself, its id, name and start time all as recorded, since Windows
 *    gives a gone process's id to another within seconds; and the browser's processes under
 *    `worker` now, in case the listing before the close failed. Only the tops of what it found,
 *    each with everything under it, so no id is ended after its process has gone. Waits up to
 *    `afterMs`.
 * 3. Ends the browser's orphans ({@link orphansOf}): processes named as its own, started since the
 *    worker, whose parent is gone, which hold the browser's pipes, so Playwright's close (which
 *    waits for every copy of its stdio pipes to close) never ends (#2563). On Windows CI only;
 *    elsewhere it says what it would have ended. Waits up to `afterMs`.
 * 4. Gives up: once the runner has stopped the worker and no test is running, a warning on the job
 *    names what's still running and the worker ends, which the runner expects after its stop, so
 *    the run goes on. Before then, or inside a test (whose result and trace come first), it leaves
 *    the close to Playwright, and the stall watch (#2043).
 */
export async function closeWithin(
  closing: Promise<unknown>,
  recorded: readonly Listed[],
  options: {
    readonly name: string;
    readonly limitMs: number;
    readonly afterMs: number;
    /** When Playwright kills the browser's process tree itself, from the close's start. */
    readonly playwrightKillMs: number;
    readonly worker?: number;
    readonly tools: CloseWithinTools;
  },
): Promise<CloseOutcome> {
  const { tools } = options;
  const worker = options.worker ?? process.pid;
  const { name } = options;
  const began = Date.now();
  let failure: { readonly error: unknown } | undefined;
  const watched = closing.then(
    () => undefined,
    (error: unknown) => {
      failure = { error };
    },
  );
  if (await settlesWithin(watched, options.limitMs)) {
    const seconds = Math.round((Date.now() - began) / 1000);
    if (failure !== undefined) {
      const { error } = failure;
      tools.report(
        `${name}'s browser's close failed ${seconds} s in (#2563): ${error instanceof Error ? error.message : String(error)}`,
      );
      return "failed";
    }
    if (Date.now() - began < options.playwrightKillMs) return "closed";
    tools.report(
      `${name}'s browser closed ${seconds} s in, past the ${options.playwrightKillMs / 1000} s at which Playwright kills its process tree: that kill, or the close itself, ended it (#2563).`,
    );
    return "past Playwright's kill";
  }
  const now = await tools.list();
  const found = new Map<number, Listed>();
  for (const each of recorded.filter((was) => stillRunning(was, now))) found.set(each.id, each);
  for (const each of browserProcesses(now, worker)) found.set(each.id, each);
  // The tops: those whose parent isn't among them. Ending one ends everything under it.
  const tops = [...found.values()].filter((each) => !found.has(each.parent));
  for (const each of tops) await tools.kill(each.id, now);
  const named = (list: readonly Listed[]) =>
    list.map((each) => `${each.name} (${each.id})`).join(", ") || "none";
  const skipped = recorded.filter((each) => !found.has(each.id));
  tools.report(
    `${name}'s browser didn't close within ${options.limitMs / 1000} s (#2329): ended ` +
      named(tops) +
      (found.size > tops.length ? `, with the ${found.size - tops.length} under them` : "") +
      (skipped.length === 0 ? "" : `; gone, or their ids taken since: ${named(skipped)}`) +
      ".",
  );
  if (await settlesWithin(closing, options.afterMs)) {
    tools.report(`${name}'s browser closed once the close limit ended its processes (#2563).`);
    return "after the limit";
  }

  const later = await tools.list();
  const self = later.find((each) => each.id === worker);
  // Only the browser's own names: never a helper under it, such as conhost.exe.
  const names = new Set(
    [...recorded, ...found.values()].map((each) => each.name).filter(isBrowserProcess),
  );
  const orphans = self === undefined ? [] : orphansOf(later, self, names);
  if (orphans.length > 0) {
    if (tools.endsOrphans) {
      const ids = new Set(orphans.map((each) => each.id));
      for (const each of orphans.filter((orphan) => !ids.has(orphan.parent))) {
        await tools.kill(each.id, later);
      }
      tools.report(
        `${name}'s browser still hadn't closed: ended its orphans, started since the worker with no parent running: ${named(orphans)} (#2563).`,
      );
      if (await settlesWithin(closing, options.afterMs)) {
        tools.report(`${name}'s browser closed once its orphans were ended (#2563).`);
        return "after the orphans";
      }
    } else {
      tools.report(
        `${name}'s browser still hadn't closed: on Windows CI its orphans would be ended, here they're left: ${named(orphans)} (#2563).`,
      );
    }
  }

  if (!tools.stopping()) {
    tools.report(
      `${name}'s browser still hadn't closed, and the runner hasn't stopped this worker: its close is left to Playwright, and the stall watch (#2043) (#2563).`,
    );
    return "left to Playwright";
  }
  if (tools.inTest()) {
    tools.report(
      `${name}'s browser still hadn't closed, and the runner stopped this worker mid-test: that test's result and trace come first, so its close is left to Playwright, and the stall watch (#2043) (#2563).`,
    );
    return "left to Playwright";
  }
  const last = await tools.list();
  const ended = [...found.values(), ...(tools.endsOrphans ? orphans : [])];
  const left = ended.filter((each) => stillRunning(each, last));
  const strays =
    self === undefined ? [] : orphansOf(last, self, new Set(last.map((each) => each.name)));
  tools.report(
    workflowCommand(
      "warning",
      `${name}'s browser didn't close (#2563)`,
      `${name}'s browser still hadn't closed ` +
        `${Math.round((Date.now() - began) / 1000)} s in, so the worker ends, as the runner has stopped it, and the run goes on. ` +
        `Still running of what was ended: ${named(left)}. Started since the worker with no parent running: ${named(strays)}.`,
    ),
  );
  await tools.exit();
  return "gave up";
}

/** Said for a listing that came back empty: the system's list failed or took too long (#2563). */
const NOT_LISTED = "the processes couldn't be listed";

/**
 * The browsers' processes running among `listed`, counted by kind (#2563): "WebKit 3, Playwright.exe
 * 1, Edge 0, Chromium 0, Firefox 0". Said as each worker's browser launches, on Windows CI, so a
 * slow start can be laid at a WebKit still running after its close, or cleared of it. An empty list
 * is a listing that failed, never a machine with no processes, so it says so rather than "0".
 * The names are Windows', where the counts are taken; macOS' and Linux's helpers may go uncounted.
 */
export function browserCount(listed: readonly Listed[]): string {
  if (listed.length === 0) return NOT_LISTED;
  return BROWSER_KINDS.map(
    ([kind, name]) => `${kind} ${listed.filter((each) => name.test(each.name)).length}`,
  ).join(", ");
}

/** What {@link firstPageWithin} lists and reports with: the real ones by default. */
export type FirstPageTools = {
  readonly list: () => Promise<readonly Listed[]>;
  readonly report: (line: string) => void;
  /** Adds Markdown to the job's summary, where CI has one. */
  readonly summary: (markdown: string) => void;
};

/** The real tools: the system's process list, the worker's output, and CI's job summary. */
export function firstPageTools(): FirstPageTools {
  return {
    list: listProcesses,
    report: (line) => console.error(line),
    summary: appendStepSummary,
  };
}

/** The WebKit processes and `Playwright.exe`s among `listed`, with when each started. */
function webkitLeft(listed: readonly Listed[]): readonly Listed[] {
  return listed.filter(
    (each) => WEBKIT_PROCESS.test(each.name) || PLAYWRIGHT_PROCESS.test(each.name),
  );
}

/**
 * Waits up to `limitMs` for `opening`, a first page in a browser just launched, before any test
 * uses it (#2563). Once, on Windows CI, Edge's first page never came after a launch slow from its
 * start, and its first test timed out setting it up. If it doesn't come in time, this lists the
 * processes, names any WebKit process or `Playwright.exe` still running, with when each started, in
 * a warning on the job and its summary, and fails, saying so. This check launches nothing again,
 * as that would be a retry, which #1892's rule doesn't allow for this (the coordinating session, 18
 * Dec 2026); Playwright's next worker, and the retry it refuses, launch Edge as after any failure.
 * A first page that fails, rather than hanging, fails with its own error.
 */
export async function firstPageWithin(
  opening: Promise<unknown>,
  options: { readonly name: string; readonly limitMs: number; readonly tools: FirstPageTools },
): Promise<void> {
  const { name, limitMs, tools } = options;
  let failure: { readonly error: unknown } | undefined;
  const watched = opening.then(
    () => undefined,
    (error: unknown) => {
      failure = { error };
    },
  );
  if (await settlesWithin(watched, limitMs)) {
    if (failure !== undefined) throw failure.error;
    return;
  }
  const listed = await tools.list();
  const left = webkitLeft(listed)
    .map((each) => `${each.name} (${each.id}, started ${each.started || "when, unknown"})`)
    .join(", ");
  const message =
    `${name}'s browser opened no page within ${limitMs / 1000} s, before any test (#2563). ` +
    (listed.length === 0
      ? `Which of WebKit's processes were still running isn't known: ${NOT_LISTED}.`
      : `WebKit's processes and Playwright.exe still running: ${left || "none"}. ` +
        `Its browsers' processes: ${browserCount(listed)}.`);
  tools.report(workflowCommand("warning", `${name}'s first page didn't come (#2563)`, message));
  tools.summary(`### ${name}'s first page didn't come (#2563)\n\n${message}`);
  throw new Error(message);
}

/** A page in a new context of `browser`, as each test's set-up opens first. */
async function openFirstPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

/**
 * What a worker does with its browser as it launches, before any test (#2563). On Windows CI
 * (`onCi`), it says how many of the browsers' processes are running ({@link browserCount}). For Edge
 * (`edge`), whose first page once never came, it opens a first page within `limitMs`, or fails
 * saying what was running ({@link firstPageWithin}): the first page's address, or `undefined` for
 * another browser, whose first page isn't checked. Only the opening is timed: the count is taken
 * alongside it, and the page's context is closed after.
 */
export async function checkFirstPage(
  browser: Browser,
  options: {
    readonly name: string;
    readonly edge: boolean;
    readonly onCi: boolean;
    readonly limitMs: number;
    readonly tools: FirstPageTools;
  },
): Promise<string | undefined> {
  const { name, tools } = options;
  const counted = options.onCi
    ? tools.list().then((listed) => {
        tools.report(
          `${name}'s browser launched (#2563); the browsers' processes running: ${browserCount(listed)}.`,
        );
      })
    : Promise.resolve();
  try {
    if (!options.edge) return undefined;
    const opening = openFirstPage(browser);
    await firstPageWithin(opening, { name, limitMs: options.limitMs, tools });
    const page = await opening;
    const address = page.url();
    await page.context().close();
    return address;
  } finally {
    await counted;
  }
}
