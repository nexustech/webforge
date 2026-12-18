import { type ChildProcess, execFileSync, type SpawnOptions, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, createReadStream, existsSync, mkdtempSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { listenOnUsablePort } from "@webforge/publish/ports";
import { appWindow, closeAsAPerson, startOverCdp } from "../cdp-app.js";
import { killTree } from "../processes.js";

// Webforge updates itself (0.5a, ADR 0024): an unsigned 0.0.1, installed as a person installs it,
// finds 0.0.2 on a local feed, downloads it in the background, says so, and installs it when it's
// closed. Windows only until macOS updates are signed (0.5b).
//
// It builds two installers from the e2e build `pnpm e2e:packaged` has just made, installs one into
// a folder of its own, and uninstalls it at the end. Installing still registers Webforge for the
// current user: its uninstaller and `.wforge` files, which the uninstall takes back, except for an
// empty `.wforge` key, as it does for anyone. That would also undo a Webforge the developer has
// installed themselves, so it runs only when WEBFORGE_E2E_INSTALL=1: on CI's Windows runner, which
// is thrown away afterwards, and on a developer's computer only when they ask.

const desktopDir = join(import.meta.dirname, "../../apps/desktop");
const runs = process.platform === "win32" && process.env.WEBFORGE_E2E_INSTALL === "1";
/** electron-updater's download folder, named in app-update.yml (`updaterCacheDirName`). */
const updaterCache = join(homedir(), "AppData", "Local", "@webforgedesktop-updater");

let workDir: string;
let installDir: string;
let feed: Server | undefined;
let child: ChildProcess | undefined;
let browser: Browser | undefined;
/** The setup's builds and install still running, with their heartbeats, for afterAll to end. */
const working = new Set<{ readonly child: ChildProcess; readonly heartbeat: NodeJS.Timeout }>();
/** How often a setup step that is still running says so (#2301). */
const HEARTBEAT_MS = 30_000;

test.describe.configure({ mode: "serial" });
test.skip(!runs, "Installs Webforge: Windows with WEBFORGE_E2E_INSTALL=1 only");

/**
 * Builds the NSIS installer of `version` from the e2e build in `out/` (the desktop app's
 * `package:installer`), making no shortcuts on the desktop or in the Start menu.
 */
async function buildInstaller(version: string): Promise<string> {
  const output = join(workDir, version);
  await test.step(`builds the ${version} installer`, () =>
    runReporting(
      `building the ${version} installer`,
      "pnpm",
      [
        "run",
        "package:installer",
        `-c.extraMetadata.version=${version}`,
        `-c.directories.output=${output}`,
        "-c.nsis.createDesktopShortcut=false",
        "-c.nsis.createStartMenuShortcut=false",
      ],
      { cwd: desktopDir, stdio: ["ignore", "pipe", "pipe"], shell: true },
    ));
  return output;
}

/**
 * Runs `command` without blocking the worker, its output (if piped) passed on as the test's, and
 * says it's still `doing` every 30 s until it ends, which throws unless it ended well.
 *
 * On purpose, for CI's stall watch (e2e/stall-watch.reporter.ts, #2043), which ends a worker that
 * says nothing for the test's declared timeout and three minutes (about four here: beforeAll's 15
 * minutes is set as it runs, which the watch can't see). A quiet execFileSync building the
 * installers was ended mid-build (#2301). Its output alone isn't enough: electron-builder says
 * "building target=nsis" and then nothing while 7za and makensis run, which took 45–50 s on a
 * good run, and on the one ended (run 48594178831) 7za was still running about four minutes in.
 * Keep the heartbeat, the output and the steps.
 */
async function runReporting(
  doing: string,
  command: string,
  args: readonly string[],
  options: SpawnOptions,
): Promise<void> {
  const started = Date.now();
  const child = spawn(command, args, options);
  // Through this process's own output, which Playwright reports, not inherited past it.
  child.stdout?.on("data", (chunk: Buffer) => process.stdout.write(chunk));
  child.stderr?.on("data", (chunk: Buffer) => process.stderr.write(chunk));
  const heartbeat = setInterval(() => {
    process.stdout.write(`Still ${doing} (${Math.round((Date.now() - started) / 1000)} s).\n`);
  }, HEARTBEAT_MS);
  const entry = { child, heartbeat };
  working.add(entry);
  try {
    // "close", not "exit": the piped output has all been passed on by then.
    const [code, signal] = (await once(child, "close")) as [number | null, NodeJS.Signals | null];
    if (code !== 0) {
      throw new Error(`${doing} ended with ${signal === null ? `exit code ${code}` : signal}`);
    }
  } finally {
    clearInterval(heartbeat);
    working.delete(entry);
  }
}

/** Ends the setup's builds and install still running, with their child processes (7za, makensis). */
async function endSetup(): Promise<void> {
  for (const { child, heartbeat } of working) {
    clearInterval(heartbeat);
    if (child.pid !== undefined && child.exitCode === null) await killTree(child.pid);
  }
  working.clear();
}

/** Serves `dir`'s files over http on this computer: the update feed. */
async function serve(dir: string): Promise<string> {
  const server = createServer((request, response) => {
    const name = basename(decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname));
    const path = join(dir, name);
    if (name === "" || !existsSync(path)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-length": statSync(path).size });
    createReadStream(path).pipe(response);
  });
  // A port Electron's network stack reaches: never one it refuses (#1492).
  const port = await listenOnUsablePort(server, "127.0.0.1");
  feed = server;
  return `http://127.0.0.1:${port}/`;
}

/** Starts the installed Webforge with its own user data, and gives its window. */
async function launch(env: NodeJS.ProcessEnv = {}): Promise<Page> {
  ({ child, browser } = await startOverCdp(
    join(installDir, "Webforge.exe"),
    [`--user-data-dir=${join(workDir, "user-data")}`],
    env,
  ));
  return appWindow(browser);
}

type Webforge = {
  app: { getInfo(): Promise<{ version: string }> };
  updates: { status(): Promise<{ state: string; version?: string }> };
};
const webforge = (page: Page) => page.evaluate(() => "webforge" in window);
const version = (page: Page) =>
  page.evaluate(
    async () =>
      (await (window as unknown as { webforge: Webforge }).webforge.app.getInfo()).version,
  );
const updateStatus = (page: Page) =>
  page.evaluate(() => (window as unknown as { webforge: Webforge }).webforge.updates.status());

/**
 * The installed Webforge's version as Windows' Apps list has it, which the installer writes as it
 * finishes, and whether an installer is still running: `0.0.1 idle` or `0.0.2 installing`.
 */
const installState = () =>
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      [
        String.raw`$app = Get-ChildItem HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall`,
        "| ForEach-Object { Get-ItemProperty $_.PSPath }",
        `| Where-Object { $_.UninstallString -like '*${installDir}*' } | Select-Object -First 1;`,
        "$busy = @(Get-Process | Where-Object { $_.ProcessName -like 'Webforge-Setup*' }).Count;",
        "\"$($app.DisplayVersion) $(if ($busy) { 'installing' } else { 'idle' })\"",
      ].join(" "),
    ],
    { encoding: "utf8" },
  ).trim();

/** What Windows runs for a double-clicked `.wforge`, as the installer registered it. */
const wforgeCommand = () =>
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      [
        String.raw`$type = (Get-ItemProperty 'HKCU:\Software\Classes\.wforge').'(default)';`,
        String.raw`(Get-ItemProperty "HKCU:\Software\Classes\$type\shell\open\command").'(default)'`,
      ].join(" "),
    ],
    { encoding: "utf8" },
  ).trim();

test.beforeAll(async () => {
  // Two installers (a few minutes each), and installing.
  test.setTimeout(15 * 60_000);
  workDir = mkdtempSync(join(tmpdir(), "webforge-update-"));
  installDir = join(workDir, "installed");
  const first = await buildInstaller("0.0.1");
  const second = await buildInstaller("0.0.2");
  // Beta's feed file, as the release workflow uploads it beside Stable's (5.2, ADR 0024): a
  // version below 1.0.0 follows Beta.
  copyFileSync(join(second, "latest.yml"), join(second, "beta.yml"));
  // Silent, into a folder of the test's own, as electron-builder's per-user installer allows; a
  // step that doesn't block, as the builds (#2301).
  await test.step("installs 0.0.1", () =>
    runReporting(
      "installing 0.0.1",
      join(first, "Webforge-Setup-0.0.1.exe"),
      ["/S", `/D=${installDir}`],
      { stdio: "ignore" },
    ));
});

/** Ends Webforge and every process it started, as a failed test can leave them. */
async function endWebforge(): Promise<void> {
  await browser?.close();
  browser = undefined;
  if (child?.pid !== undefined && child.exitCode === null) {
    const exited = once(child, "exit");
    execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    await exited;
  }
}

test.afterAll(async () => {
  test.setTimeout(3 * 60_000);
  // A build or the install that failed or ran out of time, so it isn't writing into workDir as it's
  // removed: an EBUSY there would hide the real error.
  await endSetup();
  await endWebforge();
  feed?.close();
  // An update a failed test left installing finishes first: its installer holds the files.
  await expect
    .poll(() => installState().endsWith("idle"), { timeout: 2 * 60_000, intervals: [2_000] })
    .toBe(true);
  // Uninstalled as Windows' Apps list does it, silently. `_?=` runs the uninstaller where it is,
  // so this waits for it rather than for a copy it starts.
  const uninstaller = join(installDir, "Uninstall Webforge.exe");
  if (existsSync(uninstaller)) {
    execFileSync(uninstaller, ["/currentuser", "/S", `_?=${installDir}`], { timeout: 120_000 });
  }
  await rm(updaterCache, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  await rm(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
});

// Quarantined on Windows CI (#2628): the installed 0.0.1 once showed no window within 5 s of its
// launch, and passed when run again. With the file's only test left out, its beforeAll and
// afterAll don't run either, so auto-update has no E2E test until the fix: only the unit tests
// in apps/desktop/src/main (updates.test.ts, updates-ipc.test.ts) cover it.
test.fixme("an installed 0.0.1 downloads 0.0.2 from its feed, says so, and installs it when closed", async () => {
  test.setTimeout(5 * 60_000);
  // A double-clicked site opens in Webforge (P1): the packaged app's own test opens one so.
  expect(wforgeCommand()).toBe(`${join(installDir, "Webforge.exe")} "%1"`);
  const page = await launch({ WEBFORGE_E2E_UPDATE_FEED: await serve(join(workDir, "0.0.2")) });
  expect(await version(page)).toBe("0.0.1");

  // The first check is 10 s after the window opens; then the download, in the background.
  await expect
    .poll(() => updateStatus(page), { timeout: 3 * 60_000, intervals: [1_000] })
    .toEqual({ state: "downloaded", version: "0.0.2" });
  await expect(
    page.getByText("Webforge 0.0.2 is ready: it installs when you close Webforge."),
  ).toBeVisible();
  expect(installState()).toBe("0.0.1 idle");

  // Closed as the person closes it: the installer starts once Webforge has closed its site.
  const running = child as ChildProcess;
  const exited = once(running, "exit");
  await closeAsAPerson(running);
  await exited;
  await endWebforge();
  await expect.poll(installState, { timeout: 2 * 60_000, intervals: [2_000] }).toBe("0.0.2 idle");

  // The new version starts, with no update left to install.
  const updated = await launch();
  expect(await webforge(updated)).toBe(true);
  expect(await version(updated)).toBe("0.0.2");
});
