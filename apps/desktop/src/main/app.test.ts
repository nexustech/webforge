import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { t } from "@webforge/i18n";
import { testSite } from "@webforge/model/testing";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { type AiRequest, aiInternalChannels } from "../shared/ipc/ai.js";
import { appChannels } from "../shared/ipc/app.js";
import { MEDIA_SCHEME } from "../shared/ipc/media.js";
import { prefsChannels } from "../shared/ipc/prefs.js";
import { type ProjectSummary, projectChannels } from "../shared/ipc/project.js";
import { updatesChannels } from "../shared/ipc/updates.js";
import { versionsChannels } from "../shared/ipc/versions.js";
import { allChannels } from "../shared/ipc-contract.js";
import type { AiBridge } from "./ai-apps/ai-ipc.js";
import { startApp } from "./app.js";
import type { AppElectron, AppParts } from "./app-parts.js";
import { fakeIpc } from "./fake-ipc.test-helper.js";
import { fakeWorker } from "./fake-worker.test-helper.js";
import { fakeWriterThread } from "./fake-writer-thread.test-helper.js";
import { FONT_SCHEME } from "./fonts.js";
import { hiddenWindows } from "./hidden-windows.js";
import { registerDomain } from "./ipc.js";
import { ProjectSession } from "./project-session.js";
import type { RecoveryDialogs } from "./recovery.js";
import { startupTimes } from "./startup-timing.js";

type Listener = (...args: unknown[]) => unknown;

/** Listeners by event, as Electron's emitters keep them. */
function emitter() {
  const listeners = new Map<string, Listener[]>();
  return {
    on(event: string, listener: Listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    once(event: string, listener: Listener) {
      const once: Listener = (...args) => {
        listeners.set(
          event,
          (listeners.get(event) ?? []).filter((each) => each !== once),
        );
        return listener(...args);
      };
      listeners.set(event, [...(listeners.get(event) ?? []), once]);
    },
    emit(event: string, ...args: unknown[]) {
      for (const listener of listeners.get(event) ?? []) listener(...args);
    },
    has: (event: string) => listeners.has(event),
  };
}

const tempDir = tempDirFactory("webforge-app-");
// The app trusts the dev server's page when ELECTRON_RENDERER_URL is set (app.ts): unset here,
// it trusts APP_URL whatever the shell the tests run in sets.
beforeEach(() => {
  vi.stubEnv("ELECTRON_RENDERER_URL", undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** The editor's page, as the app loads it unpackaged without a dev server (see below). */
const APP_URL = "webforge-app://editor/index.html";

/**
 * Electron as far as the app uses it, in a folder of its own for the user's data. `primary` is
 * whether this launch gets the single-instance lock.
 */
function fakeElectron(options: { primary?: boolean } = {}) {
  const userData = tempDir();
  const appEvents = emitter();
  // The app's calls, registered through main's real registration and called from its page (#1981).
  const ipc = fakeIpc(APP_URL);
  const windows: FakeWindow[] = [];
  let ready = false;

  class FakeWindow {
    readonly events = emitter();
    readonly webContents = Object.assign(emitter(), {
      reload: vi.fn(),
      send: vi.fn(),
      isCrashed: () => false,
      setZoomFactor: vi.fn(),
      getURL: () => APP_URL,
    });
    readonly options: unknown;
    destroyed = false;
    readonly maximize = vi.fn();
    readonly show = vi.fn();
    readonly focus = vi.fn();
    readonly restore = vi.fn();
    readonly setBackgroundColor = vi.fn();
    readonly setTitleBarOverlay = vi.fn();
    readonly setMinimumSize = vi.fn();
    readonly setBounds = vi.fn();
    getBounds = () => ({ x: 0, y: 0, width: 1280, height: 800 });
    readonly setWindowButtonPosition = vi.fn();
    readonly loadFile = vi.fn(async () => undefined);
    readonly loadURL = vi.fn(async () => undefined);

    constructor(options: unknown) {
      this.options = options;
      windows.push(this);
    }
    on(event: string, listener: Listener) {
      this.events.on(event, listener);
      return this;
    }
    once(event: string, listener: Listener) {
      return this.on(event, listener);
    }
    isVisible = () => false;
    isMinimized = () => false;
    isMaximized = () => false;
    isFullScreen = () => false;
    isDestroyed = () => this.destroyed;
    getNormalBounds = () => ({ x: 0, y: 0, width: 1280, height: 800 });
    close() {
      this.destroyed = true;
      windows.splice(windows.indexOf(this), 1);
    }
    static getAllWindows = () => [...windows];
    static getFocusedWindow = () => windows[0] ?? null;
  }

  const app = {
    isPackaged: false,
    setName: vi.fn(),
    setPath: vi.fn(),
    requestSingleInstanceLock: vi.fn(() => options.primary ?? true),
    releaseSingleInstanceLock: vi.fn(),
    quit: vi.fn(),
    exit: vi.fn(),
    enableSandbox: vi.fn(),
    on: (event: string, listener: Listener) => {
      appEvents.on(event, listener);
      return app;
    },
    // Ready a moment later, as Electron is: after the entry point has finished evaluating.
    whenReady: () =>
      Promise.resolve().then(() => {
        ready = true;
      }),
    isReady: () => ready,
    getPath: () => userData,
    getAppPath: () => userData,
    getVersion: () => "1.2.3",
    getPreferredSystemLanguages: () => ["en-GB"],
  };
  const session = {
    defaultSession: {
      setPermissionRequestHandler: vi.fn(),
      setPermissionCheckHandler: vi.fn(),
      protocol: { handle: vi.fn() },
      availableSpellCheckerLanguages: ["en-GB"],
      setSpellCheckerLanguages: vi.fn(),
    },
  };
  const dialog = {
    showMessageBox: vi.fn(async () => ({ response: 0, checkboxChecked: false })),
    showSaveDialog: vi.fn(async () => ({ canceled: true, filePath: "" })),
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
  };
  const electron = {
    app,
    BrowserWindow: FakeWindow,
    ClipboardItem: class {},
    clipboard: {
      read: vi.fn(async () => []),
      write: vi.fn(async () => undefined),
      has: vi.fn(async () => false),
    },
    dialog,
    // A channel registered twice throws, as Electron's own ipcMain does.
    ipcMain: ipc.ipc,
    Menu: {
      buildFromTemplate: vi.fn((template: unknown) => template),
      setApplicationMenu: vi.fn(),
    },
    // The computer set to dark: what the editor shows by default, following it (#1169).
    nativeTheme: Object.assign(new EventEmitter(), { shouldUseDarkColors: true }),
    powerMonitor: new EventEmitter(),
    net: { fetch: vi.fn() },
    protocol: { registerSchemesAsPrivileged: vi.fn() },
    screen: {
      getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
      getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    },
    session,
    shell: { openPath: vi.fn(async () => ""), showItemInFolder: vi.fn() },
    utilityProcess: { fork: vi.fn() },
  };
  const crashReports = {
    // The real ones (crash-wiring.ts) register Help → Open Crash Reports Folder, the window's
    // crash notice and the renderer's error reports.
    registerHandlers: vi.fn((ipc: Parameters<typeof registerDomain>[0]) => {
      registerDomain(
        ipc,
        () => true,
        {
          openCrashReports: appChannels.openCrashReports,
          hasCrashNotice: appChannels.hasCrashNotice,
          markCrashNoticeSeen: appChannels.markCrashNoticeSeen,
          reportError: appChannels.reportError,
        },
        {
          openCrashReports: () => true,
          hasCrashNotice: () => false,
          markCrashNoticeSeen: () => null,
          reportError: () => null,
        },
      );
    }),
    watchWorker: <W>(worker: W) => worker,
    count: () => 0,
  };
  const startCrashReports = vi.fn(() => crashReports);
  const parts: AppParts = {
    dir: join(userData, "out", "main"),
    startCrashReports: startCrashReports as unknown as AppParts["startCrashReports"],
    recoveryDialogs: () => ({}) as RecoveryDialogs,
    startStorageWriter: vi.fn(),
    updater: vi.fn(async () => {
      throw new Error("Only a packaged Windows app loads electron-updater");
    }),
  };

  return {
    electron: electron as unknown as AppElectron,
    parts,
    app,
    appEvents,
    dialog,
    session,
    userData,
    windows,
    startCrashReports,
    crashReports,
    /** Calls a call as the editor would, from the app's page, typed by the contract. */
    invoke: ipc.invoke,
    channels: () => [...ipc.channels()].sort(),
    /** Starts the app, as index.ts does. */
    start: () => startApp(electron as unknown as AppElectron, parts),
  };
}

/** An image's bytes as a copy keeps them in the user's data (1.25); returns the folder. */
function keepCopiedImage(userData: string): string {
  const folder = join(userData, "clipboard");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "a".repeat(64)), "bytes");
  return folder;
}

describe("startApp", () => {
  it("stops a session's dictionary downloads before it's ready, as the session is made (#2888)", async () => {
    // The download starts within milliseconds of the session, so this order is all that stops it.
    const { app, appEvents, start } = fakeElectron();
    const started = start();
    const setSpellCheckerDictionaryDownloadURL = vi.fn();
    const session = { setSpellCheckerDictionaryDownloadURL, setSpellCheckerLanguages: vi.fn() };
    appEvents.emit("session-created", session);

    expect(app.isReady()).toBe(false);
    expect(setSpellCheckerDictionaryDownloadURL).toHaveBeenCalledWith("http://127.0.0.1:9/");
    await started;
  });

  it("stays under 400 lines: what it wires lives in modules of its own (#985)", () => {
    const source = readFileSync(new URL("./app.ts", import.meta.url), "utf8");

    expect(source.split("\n").length).toBeLessThan(400);
  });

  it("handles every channel of the IPC contract, and no other", async () => {
    const fake = fakeElectron();

    await fake.start();

    expect(fake.channels()).toEqual(allChannels.map((entry) => entry.channel).sort());
  });

  it("marks will-finish-launching as Electron emits it, before ready (#2204)", () => {
    const fake = fakeElectron();
    void fake.start();
    performance.clearMarks();

    fake.appEvents.emit("will-finish-launching");

    expect(Object.keys(startupTimes())).toContain("will-finish-launching");
    performance.clearMarks();
  });

  it("sets Webforge up before Electron is ready: one instance, crash reports, sandbox", () => {
    const fake = fakeElectron();

    void fake.start();

    expect(fake.app.requestSingleInstanceLock).toHaveBeenCalled();
    // Named for the app in development (#450), keeping the user data folder it had: named after
    // the app, it would be the installed app's, and so would the single-instance lock kept there.
    expect(fake.app.setName).toHaveBeenCalledWith("Webforge");
    expect(fake.app.setPath).toHaveBeenCalledWith("userData", fake.userData);
    expect(fake.app.setPath.mock.invocationCallOrder[0]).toBeLessThan(
      fake.app.requestSingleInstanceLock.mock.invocationCallOrder[0] ?? 0,
    );
    expect(fake.startCrashReports).toHaveBeenCalledWith(true);
    expect(fake.app.enableSandbox).toHaveBeenCalled();
    expect(fake.app.quit).not.toHaveBeenCalled();
    expect(fake.appEvents.has("web-contents-created")).toBe(true);
  });

  it("leaves the packaged app's name and user data folder to its bundle (#450)", () => {
    const fake = fakeElectron();
    fake.app.isPackaged = true;
    // Where a packaged app keeps its bundled fonts.
    Object.defineProperty(process, "resourcesPath", { value: fake.userData, configurable: true });
    try {
      void fake.start();
    } finally {
      Reflect.deleteProperty(process, "resourcesPath");
    }

    expect(fake.app.setName).not.toHaveBeenCalled();
    expect(fake.app.setPath).not.toHaveBeenCalled();
  });

  it("opens the editor in its window, shown once it is ready, and tells of a crash", async () => {
    const fake = fakeElectron();

    await fake.start();

    expect(fake.windows).toHaveLength(1);
    const [window] = fake.windows;
    expect(window?.options).toMatchObject({ show: false, minWidth: expect.any(Number) });
    // From the app's own scheme, never `file://` (#652, S5), in the person's theme (#887).
    expect(window?.loadURL).toHaveBeenCalledWith("webforge-app://editor/index.html?theme=dark");
    expect(window?.loadFile).not.toHaveBeenCalled();
    expect(fake.electron.protocol.registerSchemesAsPrivileged).toHaveBeenCalledWith(
      expect.arrayContaining([
        {
          scheme: "webforge-app",
          privileges: { standard: true, secure: true, supportFetchAPI: true },
        },
      ]),
    );
    // No scheme keeps V8's compiled code in the profile: #893's cache, turned off (ADR 0023).
    const [schemes] = vi.mocked(fake.electron.protocol.registerSchemesAsPrivileged).mock.calls;
    expect(schemes?.[0].map(({ privileges }) => privileges?.codeCache)).not.toContain(true);
    expect(window?.maximize).toHaveBeenCalled();
    window?.events.emit("ready-to-show");
    expect(window?.show).toHaveBeenCalled();
  });

  it("doesn't update itself when run from its build folder: its update is always idle (0.5a)", async () => {
    const fake = fakeElectron();
    await fake.start();

    expect(fake.parts.updater).not.toHaveBeenCalled();
    expect(await fake.invoke(updatesChannels.status)).toEqual({ state: "idle" });
  });

  it("follows Beta below 1.0.0 and Stable from it, until the person chooses in Settings (5.2)", async () => {
    const followed = async (version: string) => {
      const fake = fakeElectron();
      fake.app.isPackaged = true;
      fake.app.getVersion = () => version;
      const channels: string[] = [];
      vi.mocked(fake.parts.updater).mockResolvedValue({
        check: async () => undefined,
        onAvailable: () => undefined,
        onDownloaded: () => undefined,
        onError: () => undefined,
        install: () => undefined,
        setChannel: (channel: string) => {
          channels.push(channel);
        },
      });
      // A packaged Windows app, the one that updates itself (0.5a).
      Object.defineProperty(process, "resourcesPath", { value: fake.userData, configurable: true });
      const platform = Object.getOwnPropertyDescriptor(process, "platform");
      Object.defineProperty(process, "platform", { value: "win32", configurable: true });
      try {
        await fake.start();
        await vi.waitFor(() => expect(channels).not.toEqual([]));
        await fake.invoke(prefsChannels.set, { theme: "light" });
        await fake.invoke(prefsChannels.set, { updateChannel: "stable" });
        await fake.invoke(prefsChannels.set, { updateChannel: "beta" });
      } finally {
        Reflect.deleteProperty(process, "resourcesPath");
        if (platform !== undefined) Object.defineProperty(process, "platform", platform);
      }
      return channels;
    };

    // Nothing chosen: Beta before 1.0, as every build then is a prerelease; a choice after.
    expect(await followed("0.9.0")).toEqual(["beta", "stable", "beta"]);
    expect(await followed("1.0.0")).toEqual(["stable", "beta"]);
  });

  it("answers the editor's calls: its name and version, and its theme in the window's colours", async () => {
    const fake = fakeElectron();
    await fake.start();
    const [window] = fake.windows;

    await expect(fake.invoke(appChannels.getInfo)).resolves.toEqual({
      name: "Webforge",
      version: "1.2.3",
    });
    await fake.invoke(prefsChannels.set, { theme: "light" });
    await fake.invoke(prefsChannels.set, { theme: "light" });

    expect(window?.setBackgroundColor).toHaveBeenCalledTimes(1);
  });

  it("follows the computer's light or dark setting by default, as it changes (#1169)", async () => {
    const fake = fakeElectron();
    const nativeTheme = fake.electron.nativeTheme as unknown as EventEmitter & {
      shouldUseDarkColors: boolean;
    };
    await fake.start();
    const [window] = fake.windows;
    // The computer is dark: the window opens in the dark theme's colour.
    expect(window?.options).toMatchObject({ backgroundColor: "#2c3134" });

    nativeTheme.shouldUseDarkColors = false;
    nativeTheme.emit("updated");
    expect(window?.setBackgroundColor).toHaveBeenLastCalledWith("#edf0f4");

    // A person who chose Dark keeps it, whatever the computer does.
    await fake.invoke(prefsChannels.set, { theme: "dark" });
    expect(window?.setBackgroundColor).toHaveBeenLastCalledWith("#2c3134");
    nativeTheme.emit("updated");
    expect(window?.setBackgroundColor).toHaveBeenCalledTimes(2);
  });

  it("opens the editor at the interface zoom the person left, and zooms every window as it changes", async () => {
    const fake = fakeElectron();
    writeFileSync(join(fake.userData, "preferences.json"), JSON.stringify({ interfaceZoom: 1.25 }));
    // Windows' title bar controls; a Mac's traffic lights are interface-zoom.test.ts's.
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    Object.defineProperty(process, "platform", { value: "win32", configurable: true });
    onTestFinished(() => {
      if (platform !== undefined) Object.defineProperty(process, "platform", platform);
    });
    await fake.start();
    const [window] = fake.windows;

    expect(window?.options).toMatchObject({
      webPreferences: { zoomFactor: 1.25, sandbox: true, contextIsolation: true },
    });
    expect(window?.setMinimumSize).toHaveBeenCalledWith(1200, 750);
    await fake.invoke(prefsChannels.set, { interfaceZoom: 1.5 });
    await fake.invoke(prefsChannels.set, { theme: "light" });

    expect(window?.webContents.setZoomFactor).toHaveBeenCalledTimes(1);
    expect(window?.webContents.setZoomFactor).toHaveBeenCalledWith(1.5);
    expect(window?.setMinimumSize).toHaveBeenLastCalledWith(1440, 900);
    // The 1280 × 800 window grows to it, on its screen.
    expect(window?.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 1440, height: 900 });
    // The theme's colours keep the zoomed title bar's height.
    expect(window?.setTitleBarOverlay).toHaveBeenLastCalledWith(
      expect.objectContaining({ height: 60 }),
    );
  });

  it("opens the editor's page in the theme the person chose, for its start-up screen", async () => {
    const fake = fakeElectron();
    writeFileSync(join(fake.userData, "preferences.json"), JSON.stringify({ theme: "light" }));

    await fake.start();

    expect(fake.windows[0]?.loadURL).toHaveBeenCalledWith(
      "webforge-app://editor/index.html?theme=light",
    );
  });

  it("only exits as a second launch, at once, having handed its site over (#1084)", async () => {
    const fake = fakeElectron({ primary: false });

    const started = fake.start();
    await Promise.race([started, new Promise((resolve) => setTimeout(resolve, 20))]);

    // Not quit(): that ends the process only once Electron is ready, up to a minute later.
    expect(fake.app.exit).toHaveBeenCalledWith(0);
    expect(fake.app.quit).not.toHaveBeenCalled();
    expect(fake.startCrashReports).toHaveBeenCalledWith(false);
    expect(fake.windows).toHaveLength(0);
  });

  it("closes the site, releases the lock and exits when quitting, once", async () => {
    const fake = fakeElectron();
    await fake.start();
    const preventDefault = vi.fn();

    const kept = keepCopiedImage(fake.userData);

    fake.appEvents.emit("before-quit");
    fake.appEvents.emit("will-quit", { preventDefault });
    fake.appEvents.emit("will-quit", { preventDefault });
    await vi.waitFor(() => expect(fake.app.exit).toHaveBeenCalledWith(0));

    // The copied elements' images don't outlive Webforge (R13d).
    expect(existsSync(kept)).toBe(false);
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(fake.app.exit).toHaveBeenCalledTimes(1);
    expect(fake.app.releaseSingleInstanceLock).toHaveBeenCalledTimes(1);
  });

  /** Threads that never answer, as on a stalled disk: gives the one asked for a job of `type`. */
  function stalledThreads(parts: AppParts) {
    const threads: ReturnType<typeof fakeWriterThread>[] = [];
    vi.mocked(parts.startStorageWriter).mockImplementation(() => {
      const fake = fakeWriterThread();
      threads.push(fake);
      return fake.thread;
    });
    const isOf = (type: string) => (each: { readonly message: unknown }) =>
      (each.message as { readonly type: string }).type === type;
    return (type: string) => threads.find(({ sent }) => sent.some(isOf(type)));
  }

  it("stops a version being read before its closing window saves the last changes (#2751)", async () => {
    const fake = fakeElectron();
    vi.mocked(fake.electron.utilityProcess.fork).mockReturnValue(
      fakeWorker().worker as unknown as ReturnType<AppElectron["utilityProcess"]["fork"]>,
    );
    const asking = stalledThreads(fake.parts);
    const path = join(tempDir(), "Bakery.wforge");
    const store = ProjectStore.create(path, { name: "Bakery" });
    store.saveSite(testSite());
    const { id } = store.saveVersion("First", "manual");
    store.close();
    const started = fake.start();
    fake.appEvents.emit("open-file", { preventDefault: vi.fn() }, path);
    await started;
    const sessionId = (await fake.invoke(projectChannels.getCurrent))?.sessionId ?? "";
    const opening = fake.invoke(versionsChannels.openAsNewSite, sessionId, id, "Copy");
    await vi.waitFor(() => expect(asking("read-version")).toBeDefined());
    const [window] = fake.windows;
    const stoppedFirst: boolean[] = [];
    window?.webContents.send.mockImplementation((channel: string) => {
      if (channel === "app:flush") {
        stoppedFirst.push(asking("read-version")?.terminate.mock.calls.length === 1);
      }
    });

    window?.events.emit("close", { preventDefault: vi.fn() });

    expect(stoppedFirst).toEqual([true]);
    expect(await opening).toEqual({ status: "canceled" });
    fake.appEvents.emit("will-quit", { preventDefault: vi.fn() });
    await vi.waitFor(() => expect(fake.app.exit).toHaveBeenCalled());
  });

  it("stops a site's ZIP being read as it quits (#2751)", async () => {
    const fake = fakeElectron();
    const asking = stalledThreads(fake.parts);
    fake.dialog.showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: [join(fake.userData, "Bakery.zip")],
    } as never);
    await fake.start();
    void fake.invoke(projectChannels.openZip);
    await vi.waitFor(() => expect(asking("read-site-zip")).toBeDefined());

    fake.appEvents.emit("before-quit");
    fake.appEvents.emit("will-quit", { preventDefault: vi.fn() });
    await vi.waitFor(() => expect(fake.app.exit).toHaveBeenCalledWith(0));

    expect(asking("read-site-zip")?.terminate).toHaveBeenCalledOnce();
  });

  it("forgets the copied images when its window is focused after something else was copied", async () => {
    const fake = fakeElectron();
    await fake.start();
    // The fake system clipboard holds nothing, so no elements.
    const kept = keepCopiedImage(fake.userData);

    fake.windows[0]?.events.emit("focus");

    await vi.waitFor(() => expect(existsSync(kept)).toBe(false));
  });

  it("quits when its window closes, and opens one again from the Dock", async () => {
    const fake = fakeElectron();
    await fake.start();

    fake.appEvents.emit("window-all-closed");
    expect(fake.app.quit).toHaveBeenCalled();
    fake.windows[0]?.close();
    fake.appEvents.emit("activate");
    fake.appEvents.emit("activate");

    expect(fake.windows).toHaveLength(1);
  });

  it("tells the person when a site handed over by a second launch can't be opened", async () => {
    const fake = fakeElectron();
    await fake.start();

    fake.appEvents.emit("second-instance", {}, ["webforge", "Missing.wforge"], fake.parts.dir);

    await vi.waitFor(() =>
      expect(fake.dialog.showMessageBox).toHaveBeenCalledWith(
        fake.windows[0],
        expect.objectContaining({ type: "warning" }),
      ),
    );
  });

  it("tells the person when a site their page asked for can't be opened, once that page has gone (#3162)", async () => {
    const fake = fakeElectron();
    let choose: (chosen: { canceled: boolean; filePaths: never[] }) => void = () => undefined;
    fake.dialog.showOpenDialog.mockReturnValueOnce(
      new Promise((resolve) => {
        choose = resolve;
      }),
    );
    await fake.start();
    const asked = fake.invoke(projectChannels.open);
    await vi.waitFor(() => expect(fake.dialog.showOpenDialog).toHaveBeenCalledOnce());

    // Another site's page replaces it, as a hand-off's does, with the Open dialog still up.
    const reload = { url: APP_URL, isMainFrame: true, isSameDocument: false };
    fake.windows[0]?.webContents.emit("did-start-navigation", reload);
    choose({ canceled: false, filePaths: [join(fake.parts.dir, "Missing.wforge")] as never[] });

    expect(await asked).toMatchObject({ status: "failed" });
    await vi.waitFor(() =>
      expect(fake.dialog.showMessageBox).toHaveBeenCalledWith(
        fake.windows[0],
        expect.objectContaining({ type: "warning" }),
      ),
    );
  });

  it("opens a site macOS hands it before it is ready, once it is", async () => {
    const fake = fakeElectron();
    const open = vi.spyOn(ProjectSession.prototype, "open");
    const preventDefault = vi.fn();
    const path = join(fake.parts.dir, "Missing.wforge");
    const started = fake.start();

    fake.appEvents.emit("open-file", { preventDefault }, path);
    expect(fake.app.isReady()).toBe(false);
    await started;

    expect(preventDefault).toHaveBeenCalled();
    // Opened as the start-up site, before the window, not handed over afterwards.
    expect(open).toHaveBeenCalledWith(path);
    expect(open).toHaveBeenCalledOnce();
    expect(fake.windows).toHaveLength(1);
    // It's missing, which is said over the window once it shows, never before (#1733).
    expect(fake.dialog.showMessageBox).not.toHaveBeenCalled();
    fake.windows[0]?.events.emit("show");
    await vi.waitFor(() =>
      expect(fake.dialog.showMessageBox).toHaveBeenCalledWith(
        fake.windows[0],
        expect.objectContaining({
          type: "warning",
          buttons: ["Choose Another File\u2026", "Close"],
        }),
      ),
    );
  });

  it("says over the start screen that a site given at launch can't be read, taking no backup of it (#3164)", async () => {
    const fake = fakeElectron();
    const path = join(fake.parts.dir, "Bakery.wforge");
    mkdirSync(fake.parts.dir, { recursive: true });
    const store = ProjectStore.create(path, { name: "Bakery" });
    store.commit([{ type: "put", id: "site", kind: "site", content: {} }]);
    store.close();
    const started = fake.start();
    fake.appEvents.emit("open-file", { preventDefault: vi.fn() }, path);
    await started;

    expect(await fake.invoke(projectChannels.getCurrent)).toBeNull();
    expect(existsSync(join(fake.app.getPath(), "backups"))).toBe(false);
    fake.windows[0]?.events.emit("show");
    await vi.waitFor(() =>
      expect(fake.dialog.showMessageBox).toHaveBeenCalledWith(
        fake.windows[0],
        expect.objectContaining({
          message: expect.stringContaining("This version of Webforge can't open this site"),
        }),
      ),
    );
  });

  it("says nothing more at launch when the person declined a damaged site's backups (#1733)", async () => {
    const fake = fakeElectron();
    // As `openOrRecover` answers once the recovery box is left with Cancel.
    vi.spyOn(ProjectSession.prototype, "open").mockResolvedValue({ status: "canceled" } as never);
    const started = fake.start();
    fake.appEvents.emit("open-file", { preventDefault: vi.fn() }, join(fake.parts.dir, "D.wforge"));
    await started;

    fake.windows[0]?.events.emit("show");
    await Promise.resolve();
    expect(fake.dialog.showMessageBox).not.toHaveBeenCalled();
  });

  it("starts the canvas's styles worker as the window opens with a site, while the editor loads (#894)", async () => {
    const fake = fakeElectron();
    const worker = fakeWorker();
    vi.mocked(fake.electron.utilityProcess.fork).mockReturnValue(
      worker.worker as unknown as ReturnType<AppElectron["utilityProcess"]["fork"]>,
    );
    vi.spyOn(ProjectSession.prototype, "open").mockResolvedValue({ status: "opened" } as never);
    vi.spyOn(ProjectSession.prototype, "current").mockReturnValue({} as ProjectSummary);
    const started = fake.start();
    fake.appEvents.emit("open-file", { preventDefault: vi.fn() }, join(fake.parts.dir, "A.wforge"));

    await started;

    expect(fake.windows).toHaveLength(1);
    expect(fake.electron.utilityProcess.fork).toHaveBeenCalledOnce();
    expect(fake.electron.utilityProcess.fork).toHaveBeenCalledWith(expect.any(String), [], {
      serviceName: "Webforge canvas styles",
    });
    // Started without a job: the canvas's first CSS is its first.
    expect(worker.jobs).toEqual([]);
  });

  it("starts no worker for the start screen, which may never open a site (#894)", async () => {
    const fake = fakeElectron();

    await fake.start();

    expect(fake.windows).toHaveLength(1);
    expect(fake.electron.utilityProcess.fork).not.toHaveBeenCalled();
  });

  it("serves no Media or font that isn't there, and leaves the menu bar to macOS", async () => {
    const fake = fakeElectron();
    await fake.start();
    const handle = vi.mocked(fake.session.defaultSession.protocol.handle);
    const respond = (scheme: string, url: string) => {
      const handler = handle.mock.calls.find(([name]) => name === scheme)?.[1] as
        | ((request: { url: string; method: string }) => Promise<Response>)
        | undefined;
      if (handler === undefined) throw new Error(`no handler for ${scheme}`);
      return handler({ url, method: "GET" });
    };

    expect((await respond(MEDIA_SCHEME, `${MEDIA_SCHEME}://media/${"a".repeat(64)}`)).ok).toBe(
      false,
    );
    expect((await respond(FONT_SCHEME, `${FONT_SCHEME}://fonts/missing.woff2`)).ok).toBe(false);
    // The app's pages: only files of its renderer folder.
    expect((await respond("webforge-app", "webforge-app://editor/../main/index.js")).ok).toBe(
      false,
    );
    await expect(fake.invoke(appChannels.setNativeMenus, [])).resolves.toBeNull();
  });

  it("opens a window again for a site handed over while none is open", async () => {
    const fake = fakeElectron();
    await fake.start();
    fake.windows[0]?.close();

    fake.appEvents.emit("second-instance", {}, ["webforge"], fake.parts.dir);

    await vi.waitFor(() => expect(fake.windows).toHaveLength(1));
  });

  it("tells the features of the editor's page, in a window opened again too, but not of an old window's (#2682)", async () => {
    // AI apps' bridge, as the E2E tests reach it: its requests wait on the window's page.
    vi.stubEnv("WEBFORGE_E2E_AI", "1");
    onTestFinished(() => {
      Reflect.deleteProperty(globalThis, "webforgeAi");
    });
    vi.spyOn(ProjectSession.prototype, "staleReason").mockReturnValue(undefined);
    const fake = fakeElectron();
    await fake.start();
    const { webforgeAi: ai } = globalThis as { webforgeAi?: Pick<AiBridge, "ask"> };
    if (ai === undefined) throw new Error("AI apps' bridge isn't on main's globals");
    const outline: AiRequest = { kind: "query", name: "outline", input: {} };
    /** The window's page listens for an opening, and an AI app asks it something. */
    const asked = async () => {
      await fake.invoke(aiInternalChannels.listening, "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d", true);
      let answer: Awaited<ReturnType<AiBridge["ask"]>> | undefined;
      void ai.ask(outline).then((given) => {
        answer = given;
      });
      return () => answer;
    };
    const reloaded = { status: "not-found", message: t("aiApps.answer.reloaded") };
    const reload = { url: APP_URL, isMainFrame: true, isSameDocument: false };

    const first = fake.windows[0];
    if (first === undefined) throw new Error("No window opened");
    const firstAnswer = await asked();
    first.webContents.emit("did-start-navigation", reload);
    await vi.waitFor(() => expect(firstAnswer()).toEqual(reloaded));

    // macOS: the window closed, and a hand-off opens another before the old one's page is gone.
    first.close();
    fake.appEvents.emit("second-instance", {}, ["webforge"], fake.parts.dir);
    await vi.waitFor(() => expect(fake.windows).toHaveLength(1));
    const second = fake.windows[0];
    if (second === undefined || second === first) throw new Error("No window opened again");
    const secondAnswer = await asked();
    first.webContents.emit("destroyed");
    first.webContents.emit("did-start-navigation", reload);
    await Promise.resolve();
    expect(secondAnswer()).toBeUndefined();
    // Its own page is heard, though no feature asked to watch it.
    second.webContents.emit("render-process-gone");
    await vi.waitFor(() =>
      expect(secondAnswer()).toEqual({
        status: "not-found",
        message: t("aiApps.answer.siteClosed"),
      }),
    );
  });

  it("never takes a window a page is drawn in for the editor's, listed first or not (#1561)", async () => {
    const fake = fakeElectron();
    await fake.start();
    fake.windows[0]?.close();
    // A version's picture being drawn, the only window listed, as macOS listed it first.
    const drawing = new fake.electron.BrowserWindow({ show: false });
    hiddenWindows.add(drawing);

    fake.appEvents.emit("second-instance", {}, ["webforge"], fake.parts.dir);

    // No editor's window was open: a new one opens beside it.
    await vi.waitFor(() => expect(fake.windows).toHaveLength(2));
  });

  it("never zooms or colours a window no one sees as the editor's (6.23)", async () => {
    const fake = fakeElectron();
    await fake.start();
    new fake.electron.BrowserWindow({ show: false });
    const drawing = fake.windows[1];
    if (drawing === undefined) throw new Error("No second window");
    hiddenWindows.add(drawing);

    await fake.invoke(prefsChannels.set, { interfaceZoom: 1.5 });
    await fake.invoke(prefsChannels.set, { theme: "light" });

    expect(fake.windows[0]?.webContents.setZoomFactor).toHaveBeenCalledOnce();
    expect(fake.windows[0]?.setBackgroundColor).toHaveBeenCalledOnce();
    expect(drawing.webContents.setZoomFactor).not.toHaveBeenCalled();
    expect(drawing.setMinimumSize).not.toHaveBeenCalled();
    expect(drawing.setBackgroundColor).not.toHaveBeenCalled();
    expect(drawing.setTitleBarOverlay).not.toHaveBeenCalled();
  });

  it("keeps a second launch from releasing the lock it never held, or the copied images", async () => {
    const fake = fakeElectron({ primary: false });
    void fake.start();
    const kept = keepCopiedImage(fake.userData);

    fake.appEvents.emit("will-quit", { preventDefault: vi.fn() });
    await vi.waitFor(() => expect(fake.app.exit).toHaveBeenCalledWith(0));

    expect(fake.app.releaseSingleInstanceLock).not.toHaveBeenCalled();
    // The running Webforge's, in the same user data.
    expect(existsSync(kept)).toBe(true);
  });
});
