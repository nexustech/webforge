import type { Session, WebContents } from "electron";
import { describe, expect, it, vi } from "vitest";
import {
  createSecureWebPreferences,
  hardenSession,
  hardenWebContents,
  isAppUrl,
  mayNavigate,
} from "./security.js";

describe("createSecureWebPreferences", () => {
  it("isolates and sandboxes the renderer", () => {
    const prefs = createSecureWebPreferences("/app/preload/index.cjs");

    expect(prefs).toMatchObject({
      preload: "/app/preload/index.cjs",
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    });
    expect(createSecureWebPreferences("/p.cjs", true).spellcheck).toBe(true);
  });
});

describe("isAppUrl", () => {
  it("accepts the dev server origin and rejects other origins", () => {
    const appUrl = "http://localhost:5173/";

    expect(isAppUrl("http://localhost:5173/index.html", appUrl)).toBe(true);
    expect(isAppUrl("http://localhost:5174/", appUrl)).toBe(false);
    expect(isAppUrl("https://example.com/", appUrl)).toBe(false);
  });

  it("accepts the app's own page on its own scheme and host in production, and nothing else (#652)", () => {
    const appUrl = "webforge-app://editor/index.html";

    expect(isAppUrl("webforge-app://editor/index.html#/pages", appUrl)).toBe(true);
    expect(isAppUrl("webforge-app://editor/index.html?x=1", appUrl)).toBe(true);
    // Another file the scheme serves: Help's page, which would run with the editor's preload,
    // or a built asset as a document.
    expect(isAppUrl("webforge-app://editor/help.html?page=export", appUrl)).toBe(false);
    expect(isAppUrl("webforge-app://editor/assets/index-B4x_9z-Q.js", appUrl)).toBe(false);
    expect(isAppUrl("webforge-app://editor/", appUrl)).toBe(false);
    // Help's own page, to Help: the editor's isn't.
    const helpUrl = "webforge-app://editor/help.html";
    expect(isAppUrl("webforge-app://editor/help.html?page=export", helpUrl)).toBe(true);
    expect(isAppUrl("webforge-app://editor/index.html", helpUrl)).toBe(false);
    // Another host, or another custom scheme: each has the origin "null", as the app's does.
    expect(isAppUrl("webforge-app://other/index.html", appUrl)).toBe(false);
    expect(isAppUrl("evil://editor/index.html", appUrl)).toBe(false);
    expect(isAppUrl("webforge-media://editor/index.html", appUrl)).toBe(false);
    expect(isAppUrl("file:///C:/Users/sam/index.html", appUrl)).toBe(false);
    expect(isAppUrl("https://example.com/", appUrl)).toBe(false);
  });

  it("accepts only the app's own file on this computer, for a file: page (S7)", () => {
    const appUrl = "file:///C:/Program%20Files/Webforge/resources/app.asar/out/renderer/index.html";

    expect(isAppUrl(`${appUrl}#/pages`, appUrl)).toBe(true);
    expect(isAppUrl("file:///C:/Users/sam/evil.html", appUrl)).toBe(false);
    expect(isAppUrl("https://example.com/", appUrl)).toBe(false);
    // The same path on another computer: Windows would open it as a network share.
    expect(isAppUrl(appUrl.replace("file:///", "file://attacker.example/"), appUrl)).toBe(false);
  });

  it("rejects malformed URLs", () => {
    expect(isAppUrl("not a url", "http://localhost:5173/")).toBe(false);
  });
});

type FakeEvent = { preventDefault: () => void };
type Navigation = Parameters<typeof mayNavigate>[0];
type Listener = (event: FakeEvent, url: string) => void;

function fakeWebContents() {
  const listeners = new Map<string, Listener>();
  const setWindowOpenHandler = vi.fn();
  const contents = {
    setWindowOpenHandler,
    on: (name: string, listener: Listener) => {
      listeners.set(name, listener);
      return contents;
    },
  };
  const emit = (name: string, url = "", details: Partial<Navigation> = {}) => {
    const event = {
      preventDefault: vi.fn(),
      url,
      isMainFrame: true,
      isSameDocument: false,
      ...details,
    };
    listeners.get(name)?.(event, url);
    return event;
  };
  return { contents: contents as unknown as WebContents, setWindowOpenHandler, emit };
}

describe("hardenWebContents", () => {
  const appUrl = "http://localhost:5173/";

  it("denies every new window", () => {
    const { contents, setWindowOpenHandler } = fakeWebContents();

    hardenWebContents(contents, appUrl);

    const handler = setWindowOpenHandler.mock.calls[0]?.[0] as () => unknown;
    expect(handler()).toEqual({ action: "deny" });
  });

  it("blocks navigation away from the app but allows reloads of the app", () => {
    const { contents, emit } = fakeWebContents();

    hardenWebContents(contents, appUrl);

    expect(emit("will-navigate", "https://example.com/").preventDefault).toHaveBeenCalled();
    expect(emit("will-navigate", "http://localhost:5173/").preventDefault).not.toHaveBeenCalled();
  });

  it("blocks frame navigations and redirects away from the app (R13d)", () => {
    const { contents, emit } = fakeWebContents();

    hardenWebContents(contents, appUrl);

    for (const name of ["will-frame-navigate", "will-redirect"]) {
      expect(
        emit(name, "https://example.com/", { isMainFrame: false }).preventDefault,
      ).toHaveBeenCalled();
      expect(emit(name, "https://example.com/").preventDefault).toHaveBeenCalled();
      expect(emit(name, "http://localhost:5173/x").preventDefault).not.toHaveBeenCalled();
    }
    expect(
      emit("will-frame-navigate", "about:srcdoc", { isMainFrame: false }).preventDefault,
    ).not.toHaveBeenCalled();
  });

  it("blocks webview tags", () => {
    const { contents, emit } = fakeWebContents();

    hardenWebContents(contents, appUrl);

    expect(emit("will-attach-webview").preventDefault).toHaveBeenCalled();
  });
});

describe("mayNavigate", () => {
  const appUrl = "file:///C:/Program%20Files/Webforge/resources/app.asar/out/renderer/index.html";
  const frame = (url: string, details: Partial<Navigation> = {}) =>
    mayNavigate({ url, isMainFrame: false, isSameDocument: false, ...details }, appUrl);

  it("lets a frame inside the page show the app, or a document the page writes", () => {
    expect(frame(appUrl)).toBe(true);
    expect(frame("about:blank")).toBe(true);
    expect(frame("about:srcdoc")).toBe(true);
    expect(frame("https://example.com/#top", { isSameDocument: true })).toBe(true);
  });

  it("lets no frame show another of the app scheme's files, the canvas's included (#652)", () => {
    const editor = "webforge-app://editor/index.html";
    const at = (url: string) =>
      mayNavigate({ url, isMainFrame: false, isSameDocument: false }, editor);
    expect(at(editor)).toBe(true);
    expect(at("webforge-app://editor/help.html")).toBe(false);
    expect(at("webforge-app://editor/assets/index-B4x_9z-Q.js")).toBe(false);
  });

  it("lets no frame show another site or another file, nor the window a blank page", () => {
    expect(frame("https://example.com/")).toBe(false);
    expect(frame("file:///C:/Users/Me/Documents/notes.html")).toBe(false);
    expect(frame("about:blank#x")).toBe(false);
    expect(frame("data:text/html,<p>hi</p>")).toBe(false);
    expect(frame("javascript:alert(1)")).toBe(false);
    expect(frame("about:blank", { isMainFrame: true })).toBe(false);
  });
});

describe("hardenSession", () => {
  it("denies every permission request and check", () => {
    const setPermissionRequestHandler = vi.fn();
    const setPermissionCheckHandler = vi.fn();
    const session = {
      setPermissionRequestHandler,
      setPermissionCheckHandler,
    } as unknown as Session;

    hardenSession(session);

    const requestHandler = setPermissionRequestHandler.mock.calls[0]?.[0] as (
      contents: unknown,
      permission: string,
      callback: (granted: boolean) => void,
    ) => void;
    const callback = vi.fn();
    requestHandler(null, "media", callback);
    expect(callback).toHaveBeenCalledWith(false);

    const checkHandler = setPermissionCheckHandler.mock.calls[0]?.[0] as () => boolean;
    expect(checkHandler()).toBe(false);
  });
});

// Security review ipc-1 (S7, docs/reviews/2026-10-30-security-review.md), restored by #652: the
// app-URL check compares the host of a file: URL too, as it does for the app's own scheme.
describe("security review ipc-1: isAppUrl with a file: URL on another host", () => {
  const appUrl = "file:///C:/Program%20Files/Webforge/resources/app.asar/out/renderer/index.html";
  const foreign =
    "file://attacker.example/C:/Program%20Files/Webforge/resources/app.asar/out/renderer/index.html";

  it("refuses the app's path on a foreign host", () => {
    expect(isAppUrl(foreign, appUrl)).toBe(false);
  });

  it("refuses a navigation of the main frame to it", () => {
    expect(mayNavigate({ url: foreign, isMainFrame: true, isSameDocument: false }, appUrl)).toBe(
      false,
    );
  });
});
