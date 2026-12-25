import type { BrowserWindow, BrowserWindowConstructorOptions, Session } from "electron";
import { COMPONENT_VIEW_SCHEME } from "../../shared/component-view-protocol.js";
import type { AppElectron } from "../app-parts.js";
import { componentViewContents, hiddenWindows } from "../hidden-windows.js";
import { createSecureWebPreferences, hardenSession } from "../security.js";

// The window a site's own components are drawn in (6.23, ADR 0028 point 2), and all that keeps
// their code in it. Each setting closes a way out that was tried with it off (#2161): the E2E spec
// `component-view.spec.ts` tries them all with a component on each system.

/**
 * The view's page policy, sent with every answer of its scheme, so a worker or a frame made from
 * one has it too. `sandbox` gives the page no origin, so it has no storage and leaves nothing for
 * the next component; it also stops dialogs, downloads and pop-ups.
 */
export const VIEW_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "connect-src 'self'",
  "img-src data:",
  "worker-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "sandbox allow-scripts",
].join("; ");

/** Where the view's network goes: a broadcast address, on which nothing can listen. */
const NOWHERE = "255.255.255.255:1";

/** The most views there can be at once: the shared one, and one for an AI's unkept component (C12). */
const VIEWS_MAX = 2;

/** A view's window, as `component-view.ts` uses it; a fake in tests. */
export type ViewWindow = {
  /** Its page's process, or undefined before it has one. */
  processId(): number | undefined;
  /**
   * Calls `listener` when the page goes: with its process's exit code when that went, or without
   * one when only the window closed, as Webforge quits or by the page's own `window.close()`.
   */
  onGone(listener: (exitCode?: number) => void): void;
  /** Ends it at once, whatever its page is doing. */
  destroy(): void;
};

/**
 * Opens a view at its own address, `origin`, all of whose requests `respond` answers; undefined
 * when there are {@link VIEWS_MAX} already.
 */
export type OpenView = (
  origin: string,
  respond: (request: Request) => Promise<Response>,
) => ViewWindow | undefined;

/** A session a view is drawn in, one view at a time, and what answers that view. */
type Place = {
  readonly partition: string;
  /** Its session's set-up, by the first view here: done once, however many wait for it. */
  ready?: Promise<void>;
  view?: { readonly origin: string; readonly respond: (request: Request) => Promise<Response> };
};

const notFound = () => new Response(null, { status: 404 });

/** `respond`'s answer with what every answer of the scheme has. */
async function guarded(answer: Promise<Response>): Promise<Response> {
  const response = await answer;
  response.headers.set("content-security-policy", VIEW_POLICY);
  // The page has no origin, so its own scheme is another's to it. Only this session has the scheme.
  response.headers.set("access-control-allow-origin", "*");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("cache-control", "no-store");
  return response;
}

/** Sets `session` up for `place`'s views: no permission, no network, and its own scheme alone. */
async function prepare(session: Session, place: Place): Promise<void> {
  hardenSession(session);
  session.webRequest.onBeforeRequest(({ url }, callback) => {
    const { view } = place;
    callback({ cancel: view === undefined || !url.startsWith(`${view.origin}/`) });
  });
  session.on("will-download", (event) => event.preventDefault());
  session.protocol.handle(COMPONENT_VIEW_SCHEME, (request) => {
    const { view } = place;
    const known = view !== undefined && request.url.startsWith(`${view.origin}/`);
    return guarded(known ? view.respond(request) : Promise.resolve(notFound()));
  });
  // What the filter never sees (WebRTC) has nowhere to go. `<-loopback>`: this computer included.
  await session.setProxy({
    mode: "fixed_servers",
    proxyRules: NOWHERE,
    proxyBypassRules: "<-loopback>",
  });
}

/** The window's settings, in `partition`: see {@link electronViews}. */
const windowOptions = (partition: string): BrowserWindowConstructorOptions => ({
  show: false,
  focusable: false,
  skipTaskbar: true,
  webPreferences: {
    ...createSecureWebPreferences(undefined),
    partition,
    webgl: false,
    disableDialogs: true,
    autoplayPolicy: "document-user-activation-required",
    // Speech would be heard: muting the page doesn't mute it.
    disableBlinkFeatures: "ScriptedSpeechSynthesis,ScriptedSpeechRecognition",
    // `<link rel="dns-prefetch">` looks a name up past the policy, the filter and the proxy, and
    // a name can carry text. Blink's own setting is all that stops it.
    additionalArguments: ["--blink-settings=dnsPrefetchingEnabled=false"],
  },
});

/**
 * Opens views: hidden windows, never shown, focused or in the taskbar, sandboxed and isolated, with
 * no preload, each in a session of its own that has no permission, no network and no scheme but the
 * view's. Like every window they open no other (`hardenWebContents`), and unlike the rest they go
 * nowhere, not even to the editor's page.
 */
export function electronViews(
  electron: Pick<AppElectron, "BrowserWindow" | "session">,
  onLoadFailed: (error: unknown) => void,
): OpenView {
  const places: readonly Place[] = Array.from({ length: VIEWS_MAX }, (_, index) => ({
    partition: `webforge-component-${index + 1}`,
  }));
  return (origin, respond) => {
    const place = places.find(({ view }) => view === undefined);
    if (place === undefined) return undefined;
    const view = { origin, respond };
    place.view = view;
    const { BrowserWindow, session } = electron;
    let window: BrowserWindow | undefined;
    let destroyed = false;
    let gone: (exitCode?: number) => void = () => undefined;

    const open = async () => {
      place.ready ??= prepare(session.fromPartition(place.partition), place);
      await place.ready;
      if (destroyed) return;
      window = new BrowserWindow(windowOptions(place.partition));
      // Before it loads: never taken for the editor's window, nor its crash for Webforge's.
      hiddenWindows.add(window);
      const { webContents } = window;
      componentViewContents.add(webContents);
      webContents.on("will-frame-navigate", (event) => event.preventDefault());
      webContents.on("render-process-gone", (_event, { exitCode }) => gone(exitCode));
      window.on("closed", () => gone());
      webContents.setAudioMuted(true);
      // Without it WebRTC sends packets past the policy and the filter, and looks names up.
      webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
      await window.loadURL(`${origin}/`);
    };
    // One that never loads never asks for a job, which its client takes as a failed start.
    open().catch((error: unknown) => {
      if (!destroyed) onLoadFailed(error);
    });

    return {
      processId: () =>
        window === undefined || window.isDestroyed()
          ? undefined
          : window.webContents.getOSProcessId(),
      onGone: (listener) => {
        gone = listener;
      },
      destroy: () => {
        if (destroyed) return;
        destroyed = true;
        if (place.view === view) delete place.view;
        if (window !== undefined && !window.isDestroyed()) window.destroy();
      },
    };
  };
}
