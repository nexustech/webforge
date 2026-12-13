import { type ChildProcess, execFileSync, spawn } from "node:child_process";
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
 * What {@link closeAsAPerson} runs in PowerShell on Windows: each visible, unowned top-level window
 * (as the taskbar shows them) of the app's process or a process under it gets `WM_CLOSE`, as its
 * title bar's close button sends it; the count closed is printed. The window belongs to Electron's
 * main process, which can be a child of the one started (Playwright's launch). No other process's
 * windows are touched.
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
    int closed = 0;
    EnumWindows((window, data) => {
      uint id;
      GetWindowThreadProcessId(window, out id);
      // GW_OWNER (4): a window with no owner is one the taskbar shows. WM_CLOSE is 0x10.
      if (Array.IndexOf(processes, id) >= 0 && IsWindowVisible(window) && GetWindow(window, 4) == IntPtr.Zero) {
        PostMessage(window, 0x10, IntPtr.Zero, IntPtr.Zero);
        closed++;
      }
      return true;
    }, IntPtr.Zero);
    return closed;
  }
}
'@
$ids = New-Object System.Collections.Generic.List[uint32]
$ids.Add([uint32]__PID__)
$all = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
do {
  $added = $false
  foreach ($each in $all) {
    if ($ids.Contains([uint32]$each.ParentProcessId) -and -not $ids.Contains([uint32]$each.ProcessId)) {
      $ids.Add([uint32]$each.ProcessId)
      $added = $true
    }
  }
} while ($added)
[WebforgeClose]::Close($ids.ToArray())
`;

/**
 * Closes the app `child` as a person does, so main's last save runs first (#2433), never with
 * `window.close()` from the page, which destroys the window without its `close` event.
 * - Windows: each window of `child`, or of a process under it, gets the close its title bar's
 *   button sends (`WM_CLOSE`, {@link CLOSE_WINDOWS}). .NET's `Process.CloseMainWindow()` looks at
 *   the one process only, which isn't always the one that owns the window.
 * - macOS and Linux: `SIGTERM`, which Electron turns into `app.quit()` (its `Browser::Quit`): the
 *   path Cmd+Q and a log-out take, asking each window to close through its `close` event.
 * It returns once the close is asked for; the caller waits for the app's exit.
 */
export function closeAsAPerson(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) throw new Error("The app has no process to close");
  if (process.platform !== "win32") {
    child.kill("SIGTERM");
    return;
  }
  const script = CLOSE_WINDOWS.replace("__PID__", String(pid));
  const closed = execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  if (Number(closed.trim()) < 1) throw new Error(`The app (process ${pid}) has no window to close`);
}
