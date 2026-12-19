import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { type Browser, chromium, expect, type Page } from "@playwright/test";
import { outputTail, sayingInError } from "./app-output.js";
import { preparedPowerShell } from "./windows-shell.js";

// A built Webforge started for a test and driven over DevTools (#1977): the packaged app's specs
// start the release or the installed app this way, where Playwright's Electron launcher can't
// reach. `perf/cold-start.perf.ts` starts dev Electron with its own watcher of both streams, as it
// also times the start-up line on stdout.

/**
 * Resolves with the DevTools address Chromium prints to stderr as it starts. It listens rather
 * than reading the stream with `for await`, whose end destroys the stream: a later write by main
 * to stderr then meets a closed pipe, and Node's EPIPE is an uncaught exception, which ends main
 * (#2628). {@link outputTail} goes on reading it.
 */
function devToolsUrl(child: ChildProcess): Promise<string> {
  const stderr = child.stderr;
  if (stderr === null)
    return Promise.reject(new Error("The app was started without a stderr pipe"));
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder("utf8");
    let output = "";
    const done = () => {
      stderr.off("data", read);
      stderr.off("close", closed);
    };
    const read = (data: Buffer) => {
      output += decoder.write(data);
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
      if (match?.[1] === undefined) return;
      done();
      resolve(match[1]);
    };
    const closed = () => {
      done();
      reject(new Error(`The app exited before DevTools started:\n${output}`));
    };
    stderr.on("data", read);
    stderr.on("close", closed);
  });
}

/** A built Webforge started for a test, and the browser connected to it over DevTools. */
export type CdpApp = {
  readonly child: ChildProcess;
  readonly browser: Browser;
  /** What main has written to stderr, its last part (#2628). */
  readonly output: () => string;
  /** When it was started, by `performance.now()`, and how long after that DevTools was up. */
  readonly startedAt: number;
  readonly devToolsAfterMs: number;
  /** The user data folder it was given (`--user-data-dir=`), where its log and crash reports go. */
  readonly userData: string | undefined;
};

const USER_DATA_ARG = "--user-data-dir=";

/**
 * Starts the built Webforge at `executable` with `args`, DevTools on a port Chromium picks (0), and
 * connects to it. `env` is added to the test's own. Its stderr is read for as long as it runs. If
 * it can't connect, the app is stopped.
 */
export async function startOverCdp(
  executable: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = {},
): Promise<CdpApp> {
  const startedAt = performance.now();
  const child = spawn(executable, [...args, "--remote-debugging-port=0"], {
    stdio: ["ignore", "ignore", "pipe"],
    env: { ...process.env, ...env },
  });
  const output = outputTail(child);
  try {
    const url = await devToolsUrl(child);
    const devToolsAfterMs = Math.round(performance.now() - startedAt);
    return {
      child,
      browser: await chromium.connectOverCDP(url),
      output,
      startedAt,
      devToolsAfterMs,
      userData: args.find((arg) => arg.startsWith(USER_DATA_ARG))?.slice(USER_DATA_ARG.length),
    };
  } catch (error) {
    child.kill();
    throw error;
  }
}

/** The app's one window, once its preload has given it `window.webforge`. */
export async function appWindow(app: CdpApp): Promise<Page> {
  const pages = () => app.browser.contexts().flatMap((context) => context.pages());
  try {
    await expect.poll(() => pages().length).toBe(1);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw await sayingInError(error, "start-up", await howFarItGot(app));
  }
  const [page] = pages();
  if (page === undefined) throw new Error("Webforge has no window");
  await page.waitForFunction(() => "webforge" in window);
  return page;
}

/** How many of main's last log lines a failed wait shows. */
const LOG_LINES = 20;

/** How long the browser has to list its targets before it's taken as not answering. */
const TARGETS_TIMEOUT_MS = 3_000;

/**
 * Where a launch whose window didn't come had got to (#2628): whether its process still runs,
 * whether its browser is connected and what targets it has, what main wrote to stderr, the last
 * lines of its log and its crash reports. One window that didn't come in 5 s, in about 400 runs,
 * said only "Received: 0", which a slow window and an app that had ended both give.
 */
async function howFarItGot(app: CdpApp): Promise<string> {
  const { child, browser } = app;
  const written = app.output().trim();
  return [
    `This launch: DevTools after ${app.devToolsAfterMs} ms, no window ${Math.round(performance.now() - app.startedAt)} ms after it started`,
    `Its process: ${processState(child)}`,
    `Its browser: ${browser.isConnected() ? `connected, ${await targets(browser)}` : "disconnected"}`,
    `main's stderr, its last part: ${written === "" ? "(nothing)" : `\n${written}`}`,
    `main.log, its last ${LOG_LINES} lines: ${logTail(app.userData)}`,
    `Crash reports: ${crashReports(app.userData)}`,
  ].join("\n");
}

function processState(child: ChildProcess): string {
  if (child.exitCode !== null) return `exited with code ${child.exitCode}`;
  if (child.signalCode !== null) return `ended by ${child.signalCode}`;
  return "running";
}

/** The browser's targets as DevTools has them, each with its type, whether attached, and its URL. */
async function targets(browser: Browser): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((resolve) => {
    timer = setTimeout(
      () => resolve(`no answer within ${TARGETS_TIMEOUT_MS} ms`),
      TARGETS_TIMEOUT_MS,
    );
  });
  const listed = (async () => {
    const session = await browser.newBrowserCDPSession();
    const { targetInfos } = await session.send("Target.getTargets");
    await session.detach().catch(() => undefined);
    if (targetInfos.length === 0) return "no targets";
    return targetInfos
      .map((info) => `${info.type} (${info.attached ? "attached" : "not attached"}) ${info.url}`)
      .join("; ");
  })().catch((error: unknown) => `its targets couldn't be listed: ${String(error)}`);
  try {
    return await Promise.race([listed, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The last {@link LOG_LINES} lines of main's log in `userData` (Electron's logs folder there). */
function logTail(userData: string | undefined): string {
  if (userData === undefined) return "(no user data folder given)";
  const log = join(userData, "logs", "main.log");
  if (!existsSync(log)) return "(none)";
  const lines = readFileSync(log, "utf8").trimEnd().split(/\r?\n/);
  return `\n${lines.slice(-LOG_LINES).join("\n")}`;
}

/**
 * The crash reports in `userData` (main's `crash-reports` folder), each with its process, kind,
 * error name and first stack frame: an uncaught exception in main ends the app and writes one.
 */
function crashReports(userData: string | undefined): string {
  if (userData === undefined) return "(no user data folder given)";
  const dir = join(userData, "crash-reports");
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")) : [];
  if (names.length === 0) return "(none)";
  return names
    .map((name) => {
      try {
        const report = JSON.parse(readFileSync(join(dir, name), "utf8")) as {
          process?: string;
          kind?: string;
          error?: { name?: string; stack?: readonly string[] };
        };
        return `\n${name}: ${report.process} ${report.kind} ${report.error?.name ?? ""} ${report.error?.stack?.[0] ?? ""}`;
      } catch {
        return `\n${name}: (unreadable)`;
      }
    })
    .join("");
}

/**
 * What {@link prepareCloseAsAPerson} runs in PowerShell on Windows ({@link preparedPowerShell}).
 * First, before it says `ready`:
 * - it reads the app's process, before anything slow, so the process it goes by is the app's;
 * - it compiles the window calls;
 * - it finds the app's processes: that one, Electron's main process, which owns the window, and
 *   each process under it that started after its parent from the same executable. A process whose
 *   parent id was reused by another program, or one the app opened (a browser), is never among
 *   them;
 * - it runs `Get-Process` once, and the window search given no process, so it posts nothing: all
 *   that's left to load after the deadline is the few calls a window match makes, a few ms.
 * Then, on a `close` line only:
 * - it keeps those processes still the ones found (their start time to 10 ms);
 * - past the deadline the line may give (ms since 1970), checked last, it says `late` and posts
 *   nothing (#2433's review: a late post could let autosave's own save pass for the close's);
 * - otherwise every visible, unowned top-level window of theirs (as the taskbar shows them) is
 *   sent `WM_CLOSE`, as its title bar's close button sends it;
 * - the count posted is printed, and none exits 3.
 */
const CLOSE_WINDOWS = String.raw`
$root = Get-CimInstance Win32_Process -Filter "ProcessId=__PID__"
if ($null -eq $root) { [Console]::Out.WriteLine('gone'); exit 4 }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class WebforgeClose {
  delegate bool EachWindow(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(EachWindow each, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint relation);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  public static int Close(uint[] processes) {
    int posted = 0;
    EnumWindows((window, data) => {
      uint id;
      GetWindowThreadProcessId(window, out id);
      // GW_OWNER (4): a window with no owner is one the taskbar shows. WM_CLOSE is 0x10.
      if (Array.IndexOf(processes, id) >= 0 && IsWindowVisible(window) && GetWindow(window, 4) == IntPtr.Zero) {
        if (PostMessage(window, 0x10, IntPtr.Zero, IntPtr.Zero)) posted++;
      }
      return true;
    }, IntPtr.Zero);
    return posted;
  }
}
'@
$all = @(Get-CimInstance Win32_Process)
$app = New-Object System.Collections.Generic.List[object]
$app.Add($root)
do {
  $added = $false
  foreach ($each in $all) {
    if ($app.ProcessId -contains $each.ProcessId) { continue }
    $parent = $app | Where-Object { $_.ProcessId -eq $each.ParentProcessId } | Select-Object -First 1
    if ($null -ne $parent -and $each.CreationDate -ge $parent.CreationDate -and $each.ExecutablePath -eq $root.ExecutablePath) {
      $app.Add($each)
      $added = $true
    }
  }
} while ($added)
# Warmed up before ready, so the close does no first-time loading after its deadline is checked:
# Get-Process's module, and the window search (EnumWindows), given no process, so it posts nothing.
Get-Process -Id $PID | Out-Null
[void][WebforgeClose]::Close([uint32[]]@())
[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()
$line = [Console]::In.ReadLine()
if ($null -eq $line) { exit 2 }
$parts = $line.Split(' ')
if ($parts[0] -ne 'close') { exit 2 }
$ids = @($app | Where-Object {
  $now = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
  $null -ne $now -and [Math]::Abs(($now.StartTime - $_.CreationDate).TotalMilliseconds) -lt 10
} | ForEach-Object { [uint32]$_.ProcessId })
# The deadline last, just before the windows are told: only the window search comes after it.
if ($parts.Length -gt 1 -and [DateTimeOffset]::Now.ToUnixTimeMilliseconds() -gt [long]$parts[1]) {
  [Console]::Out.WriteLine('late'); exit 5
}
$posted = [WebforgeClose]::Close([uint32[]]$ids)
[Console]::Out.WriteLine($posted)
if ($posted -lt 1) { exit 3 }
`;

/** Whether `child` is still running: while Node holds it, its process id isn't reused. */
const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;

/** A close made ready, as {@link prepareCloseAsAPerson} gives it. */
export type CloseAsAPerson = {
  /**
   * Closes the app as a person does, at once: "posted". Given `by` (ms since 1970), it closes only
   * before then, and otherwise leaves the app open: "late".
   */
  close(by?: number): Promise<"posted" | "late">;
  /** Ends what was made ready if `close` never came: in a `finally`. */
  dispose(): void;
};

/**
 * Makes ready to close the app `child` as a person does, so main's last save runs first (#2433),
 * never with `window.close()` from the page, which destroys the window without its `close` event.
 * The slow part runs here, so `close` acts at once, inside autosave's 2 s after an edit. For an
 * app started directly, over DevTools ({@link startOverCdp}, `cold-start.perf.ts`), whose process
 * is Electron's main: one on the fixture closes through `BrowserWindow.close()` in main.
 * - Windows: each window of the app's processes gets the close its title bar's button sends
 *   (`WM_CLOSE`, {@link CLOSE_WINDOWS}). No other program's window is touched. .NET's
 *   `Process.CloseMainWindow()` finds no main window for Electron's.
 * - macOS and Linux: `SIGTERM`, which Electron turns into `app.quit()` (`Browser::Quit`, bound in
 *   `shell/browser/electron_browser_main_parts.cc`): the path Cmd+Q and a log-out take, asking
 *   each window to close through its `close` event.
 */
export async function prepareCloseAsAPerson(child: ChildProcess): Promise<CloseAsAPerson> {
  const pid = child.pid;
  if (pid === undefined || !running(child)) throw new Error("The app has no process to close");
  if (process.platform !== "win32") {
    return {
      close: async (by) => {
        if (by !== undefined && Date.now() > by) return "late";
        if (!running(child)) throw new Error(`The app (process ${pid}) has exited`);
        child.kill("SIGTERM");
        return "posted";
      },
      dispose: () => undefined,
    };
  }
  // Ready well within closingWithin's 30 s, so an abandoned close never outlives the app's own.
  const shell = await preparedPowerShell(CLOSE_WINDOWS.replace("__PID__", String(pid)), {
    word: "close",
    readyWithinMs: 20_000,
  });
  if (!running(child)) {
    shell.dispose();
    throw new Error(`The app (process ${pid}) exited while its close was made ready`);
  }
  return {
    async close(by) {
      if (!running(child)) {
        shell.dispose();
        throw new Error(`The app (process ${pid}) has exited`);
      }
      const result = await shell.act(by === undefined ? undefined : String(by));
      if (result.code === 5) return "late";
      if (result.code === 0 && /^\d+$/.test(result.last) && Number(result.last) >= 1)
        return "posted";
      if (result.code === 3 && /^\d+$/.test(result.last)) {
        throw new Error(`The app (process ${pid}) has no window to close`);
      }
      throw new Error(
        `The app (process ${pid}) wasn't closed: PowerShell exited ${String(result.code)}, printing ${result.output || "nothing"}`,
      );
    },
    dispose: () => shell.dispose(),
  };
}

/** Closes the app `child` as a person does, at once ({@link prepareCloseAsAPerson}). */
export async function closeAsAPerson(child: ChildProcess): Promise<void> {
  const closing = await prepareCloseAsAPerson(child);
  try {
    await closing.close();
  } finally {
    closing.dispose();
  }
}
