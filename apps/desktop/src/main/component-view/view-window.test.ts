import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppElectron } from "../app-parts.js";
import { hiddenWindows, sealedContents } from "../hidden-windows.js";
import { SEALED_POLICY } from "../sealed-windows.js";
import { electronViews } from "./view-window.js";

type Listener = (...args: unknown[]) => unknown;

/** Electron's windows and sessions, as far as a view uses them, recording what it's given. */
function fakeElectron(load: () => Promise<void> = async () => undefined) {
  const windows: FakeWindow[] = [];
  const sessions = new Map<string, ReturnType<typeof fakeSession>>();
  class FakeWindow {
    readonly listeners = new Map<string, Listener>();
    readonly contentsListeners = new Map<string, Listener>();
    readonly loadURL = vi.fn(load);
    destroyed = false;
    readonly webContents = {
      on: (event: string, listener: Listener) => this.contentsListeners.set(event, listener),
      setAudioMuted: vi.fn(),
      setWebRTCIPHandlingPolicy: vi.fn(),
      getOSProcessId: () => 42,
    };
    readonly options: { webPreferences: Record<string, unknown> } & Record<string, unknown>;
    constructor(options: FakeWindow["options"]) {
      this.options = options;
      windows.push(this);
    }
    on(event: string, listener: Listener) {
      this.listeners.set(event, listener);
    }
    isDestroyed = () => this.destroyed;
    destroy() {
      this.destroyed = true;
      this.listeners.get("closed")?.();
    }
  }
  const fakeSession = () => {
    const listeners = new Map<string, Listener>();
    return {
      listeners,
      filter: undefined as Listener | undefined,
      respond: undefined as ((request: Request) => Promise<Response>) | undefined,
      setPermissionRequestHandler: vi.fn(),
      setPermissionCheckHandler: vi.fn(),
      setProxy: vi.fn(async () => undefined),
      on: (event: string, listener: Listener) => listeners.set(event, listener),
      webRequest: {
        onBeforeRequest(listener: Listener) {
          made().filter = listener;
        },
      },
      protocol: {
        handle(_scheme: string, respond: (request: Request) => Promise<Response>) {
          made().respond = respond;
        },
      },
    };
  };
  let making = "";
  const made = () => {
    const found = sessions.get(making);
    if (found === undefined) throw new Error("No session");
    return found;
  };
  const electron = {
    BrowserWindow: FakeWindow,
    session: {
      fromPartition(partition: string) {
        making = partition;
        const own = sessions.get(partition) ?? fakeSession();
        sessions.set(partition, own);
        return own;
      },
    },
  } as unknown as Pick<AppElectron, "BrowserWindow" | "session">;
  return { electron, windows, sessions };
}

const ORIGIN = "webforge-component://view-1";
const respond = async () => new Response("page");
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Whether `filter` lets `url` load. */
function lets(filter: Listener | undefined, url: string): boolean {
  let cancelled = true;
  filter?.({ url }, ({ cancel }: { cancel: boolean }) => {
    cancelled = cancel;
  });
  return !cancelled;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("electronViews (6.23)", () => {
  it("opens a hidden window with nothing of the app's, marked as no one's", async () => {
    const { electron, windows } = fakeElectron();
    const view = electronViews(electron, vi.fn())(ORIGIN, respond);
    await settled();
    const [window] = windows;
    expect(window?.options).toMatchObject({
      show: false,
      focusable: false,
      webPreferences: {
        partition: "webforge-component-1",
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webgl: false,
        disableDialogs: true,
        autoplayPolicy: "document-user-activation-required",
        disableBlinkFeatures: "ScriptedSpeechSynthesis,ScriptedSpeechRecognition",
        additionalArguments: ["--blink-settings=dnsPrefetchingEnabled=false"],
      },
    });
    expect(window?.options.webPreferences).not.toHaveProperty("preload");
    expect(window?.webContents.setWebRTCIPHandlingPolicy).toHaveBeenCalledWith(
      "disable_non_proxied_udp",
    );
    expect(window?.webContents.setAudioMuted).toHaveBeenCalledWith(true);
    expect(window?.loadURL).toHaveBeenCalledWith(`${ORIGIN}/`);
    expect(hiddenWindows.is(window)).toBe(true);
    expect(sealedContents.is(window?.webContents)).toBe(true);
    expect(view?.processId()).toBe(42);
  });

  it("goes nowhere, not even to the editor's page, and downloads nothing", async () => {
    const { electron, windows, sessions } = fakeElectron();
    electronViews(electron, vi.fn())(ORIGIN, respond);
    await settled();
    const stopped = { preventDefault: vi.fn(), url: "webforge-app://editor/index.html" };
    windows[0]?.contentsListeners.get("will-frame-navigate")?.(stopped);
    sessions.get("webforge-component-1")?.listeners.get("will-download")?.(stopped);
    expect(stopped.preventDefault).toHaveBeenCalledTimes(2);
  });

  it("loads nothing but its own view's address, and answers with the policy, whatever it is", async () => {
    const { electron, sessions } = fakeElectron();
    const view = electronViews(electron, vi.fn())(ORIGIN, respond);
    await settled();
    const session = sessions.get("webforge-component-1");
    expect(session?.setProxy).toHaveBeenCalledWith({
      mode: "fixed_servers",
      proxyRules: "255.255.255.255:1",
      proxyBypassRules: "<-loopback>",
    });
    // No permission, asked for or checked.
    expect(session?.setPermissionRequestHandler).toHaveBeenCalledOnce();
    expect(session?.setPermissionCheckHandler).toHaveBeenCalledOnce();
    expect(lets(session?.filter, `${ORIGIN}/next`)).toBe(true);
    for (const url of [
      "https://example.com/",
      "http://127.0.0.1/",
      `${ORIGIN}1/next`,
      "webforge-component://view-2/next",
      "file:///etc/passwd",
    ]) {
      expect(lets(session?.filter, url), url).toBe(false);
    }
    const ask = (url: string) => session?.respond?.(new Request(url));
    for (const [url, status] of [
      [`${ORIGIN}/`, 200],
      ["webforge-component://view-2/", 404],
    ] as const) {
      const answer = await ask(url);
      expect(answer?.status).toBe(status);
      expect(answer?.headers.get("content-security-policy")).toBe(SEALED_POLICY);
    }
    view?.destroy();
    expect(lets(session?.filter, `${ORIGIN}/next`)).toBe(false);
    expect((await ask(`${ORIGIN}/`))?.status).toBe(404);
  });

  it("has a policy that lets the page run its own scripts and ask its own address, and no more", () => {
    // Written out: a word taken off it opens something (#2161).
    expect(SEALED_POLICY).toBe(
      "default-src 'none'; script-src 'self'; connect-src 'self'; img-src data:; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts",
    );
  });

  it("opens two at most, each in a session of its own, set up once", async () => {
    const { electron, windows, sessions } = fakeElectron();
    const open = electronViews(electron, vi.fn());
    const first = open(ORIGIN, respond);
    open("webforge-component://view-2", respond);
    expect(open("webforge-component://view-3", respond)).toBeUndefined();
    await settled();
    expect([...sessions.keys()]).toEqual(["webforge-component-1", "webforge-component-2"]);
    first?.destroy();
    expect(windows[0]?.destroyed).toBe(true);
    expect(open("webforge-component://view-3", respond)).toBeDefined();
    await settled();
    expect(windows[2]?.options.webPreferences.partition).toBe("webforge-component-1");
    expect(sessions.get("webforge-component-1")?.setProxy).toHaveBeenCalledOnce();
  });

  it("sets a session up once, for a view that takes the place of one still opening", async () => {
    const { electron, windows, sessions } = fakeElectron();
    const open = electronViews(electron, vi.fn());
    open(ORIGIN, respond)?.destroy();
    open("webforge-component://view-2", respond);
    await settled();
    expect(sessions.get("webforge-component-1")?.setProxy).toHaveBeenCalledOnce();
    expect(windows).toHaveLength(1);
    expect(windows[0]?.loadURL).toHaveBeenCalledWith("webforge-component://view-2/");
  });

  it("tells of its page going, by a crash or by closing itself", async () => {
    const { electron, windows } = fakeElectron();
    const view = electronViews(electron, vi.fn())(ORIGIN, respond);
    const gone = vi.fn();
    view?.onGone(gone);
    await settled();
    windows[0]?.contentsListeners.get("render-process-gone")?.({}, { exitCode: 9 });
    expect(gone).toHaveBeenLastCalledWith(9);
    windows[0]?.listeners.get("closed")?.();
    expect(gone).toHaveBeenLastCalledWith();
  });

  it("opens no window once it was ended before it could, and says a load failed only if not", async () => {
    const failing = fakeElectron(async () => {
      throw new Error("aborted");
    });
    const onLoadFailed = vi.fn();
    const open = electronViews(failing.electron, onLoadFailed);
    const early = open(ORIGIN, respond);
    expect(early?.processId()).toBeUndefined();
    early?.destroy();
    await settled();
    expect(failing.windows).toHaveLength(0);
    expect(onLoadFailed).not.toHaveBeenCalled();
    open(ORIGIN, respond);
    await settled();
    expect(onLoadFailed).toHaveBeenCalledOnce();
  });
});
