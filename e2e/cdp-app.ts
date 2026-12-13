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
 * Closes the app `child` as a person does, so main's last save runs first (#2433), never with
 * `window.close()` from the page, which destroys the window without its `close` event.
 * - Windows: its window's close, as the title bar's button sends it (`WM_CLOSE`), through .NET's
 *   `Process.CloseMainWindow()` for `child`'s own process id. No other process is touched.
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
  const script = [
    `$app = Get-Process -Id ${pid} -ErrorAction Stop`,
    "if (-not $app.CloseMainWindow()) { throw 'The app has no window to close' }",
  ].join("; ");
  execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
    stdio: ["ignore", "ignore", "pipe"],
  });
}
