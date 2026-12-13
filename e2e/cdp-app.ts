import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { type Browser, chromium, expect, type Page } from "@playwright/test";

// A built Webforge started for a test and driven over DevTools (#1977): the packaged app's specs
// start the release or the installed app this way, where Playwright's Electron launcher can't
// reach. `perf/cold-start.perf.ts` starts dev Electron with its own watcher of both streams, as it
// also times the start-up line on stdout.

/** Resolves with the DevTools address Chromium prints to stderr as it starts. */
async function devToolsUrl(child: ChildProcess): Promise<string> {
  const stderr = child.stderr;
  if (stderr === null) throw new Error("The app was started without a stderr pipe");
  let output = "";
  stderr.setEncoding("utf8");
  for await (const chunk of stderr) {
    output += String(chunk);
    const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
    if (match?.[1] !== undefined) return match[1];
  }
  throw new Error(`The app exited before DevTools started:\n${output}`);
}

/** A built Webforge started for a test, and the browser connected to it over DevTools. */
export type CdpApp = { readonly child: ChildProcess; readonly browser: Browser };

/**
 * Starts the built Webforge at `executable` with `args`, DevTools on a port Chromium picks (0), and
 * connects to it. `env` is added to the test's own. If it can't connect, the app is stopped.
 */
export async function startOverCdp(
  executable: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = {},
): Promise<CdpApp> {
  const child = spawn(executable, [...args, "--remote-debugging-port=0"], {
    stdio: ["ignore", "ignore", "pipe"],
    env: { ...process.env, ...env },
  });
  try {
    return { child, browser: await chromium.connectOverCDP(await devToolsUrl(child)) };
  } catch (error) {
    child.kill();
    throw error;
  }
}

/** The app's one window, once its preload has given it `window.webforge`. */
export async function appWindow(browser: Browser): Promise<Page> {
  const pages = () => browser.contexts().flatMap((context) => context.pages());
  await expect.poll(() => pages().length).toBe(1);
  const [page] = pages();
  if (page === undefined) throw new Error("Webforge has no window");
  await page.waitForFunction(() => "webforge" in window);
  return page;
}

/**
 * What {@link prepareCloseAsAPerson} runs in PowerShell on Windows. First, before it says `ready`:
 * - it compiles the window calls;
 * - it finds the app's processes: the one started, Electron's main process, which owns the window,
 *   and each process under it that started after its parent from the same executable. A process
 *   whose parent id was reused by another program, or one the app opened (a browser), is never
 *   among them.
 * Then, on a `close` line only, never its input closing:
 * - each of those processes still the one found (the same start time) has every visible, unowned
 *   top-level window (as the taskbar shows them) sent `WM_CLOSE`, as its title bar's close button
 *   sends it;
 * - the count posted is printed.
 */
const CLOSE_WINDOWS = String.raw`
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
$root = Get-CimInstance Win32_Process -Filter "ProcessId=__PID__"
if ($null -eq $root) { [Console]::Out.WriteLine('gone'); exit 4 }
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
[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()
if ([Console]::In.ReadLine() -ne 'close') { exit 2 }
$ids = @($app | Where-Object {
  $now = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
  $null -ne $now -and [Math]::Abs(($now.StartTime - $_.CreationDate).TotalSeconds) -lt 1
} | ForEach-Object { [uint32]$_.ProcessId })
[Console]::Out.WriteLine([WebforgeClose]::Close([uint32[]]$ids))
`;

/** Whether `child` is still running. */
const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;

/** A close made ready, as {@link prepareCloseAsAPerson} gives it. */
export type CloseAsAPerson = {
  /** Closes the app as a person does, at once; resolves once the close is asked for. */
  close(): Promise<void>;
  /** Ends what was made ready if `close` never came: in a `finally`. */
  dispose(): void;
};

/**
 * Makes ready to close the app `child` as a person does, so main's last save runs first (#2433),
 * never with `window.close()` from the page, which destroys the window without its `close` event.
 * The slow part runs here, so `close` acts at once, well inside autosave's 2 s after an edit. For
 * an app started directly, over DevTools ({@link startOverCdp}, `cold-start.perf.ts`), whose
 * process is Electron's main: one on the fixture closes through `BrowserWindow.close()` in main.
 * - Windows: each window of the app's processes gets the close its title bar's button sends
 *   (`WM_CLOSE`, {@link CLOSE_WINDOWS}). No other program's window is touched. .NET's
 *   `Process.CloseMainWindow()` finds no main window for Electron's.
 * - macOS and Linux: `SIGTERM`, which Electron turns into `app.quit()` (its `Browser::Quit`): the
 *   path Cmd+Q and a log-out take, asking each window to close through its `close` event.
 */
export async function prepareCloseAsAPerson(child: ChildProcess): Promise<CloseAsAPerson> {
  const pid = child.pid;
  if (pid === undefined || !running(child)) throw new Error("The app has no process to close");
  if (process.platform !== "win32") {
    return {
      close: async () => {
        if (running(child)) child.kill("SIGTERM");
      },
      dispose: () => undefined,
    };
  }
  const shell = spawn(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(CLOSE_WINDOWS.replace("__PID__", String(pid)), "utf16le").toString("base64"),
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  let output = "";
  shell.stdout.setEncoding("utf8");
  shell.stdout.on("data", (chunk: string) => {
    output += chunk;
  });
  const exited = once(shell, "exit");
  try {
    await expect
      .poll(() => /^(ready|gone)$/m.exec(output)?.[1], {
        message: "PowerShell, ready to close the app",
        timeout: 30_000,
      })
      .toBeDefined();
  } catch (error) {
    shell.kill();
    throw error;
  }
  if (/^gone$/m.test(output)) throw new Error(`The app (process ${pid}) has gone`);
  return {
    async close() {
      shell.stdin.end("close\n");
      await exited;
      const posted = Number(output.trim().split(/\r?\n/).at(-1));
      if (!(posted >= 1)) throw new Error(`The app (process ${pid}) has no window to close`);
    },
    dispose() {
      if (running(shell)) shell.kill();
    },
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
