import type { BrowserWindow, BrowserWindowConstructorOptions, Session } from "electron";
import type { AppElectron } from "./app-parts.js";
import { hiddenWindows, sealedContents } from "./hidden-windows.js";
import { createSecureWebPreferences, hardenSession } from "./security.js";

// The windows Webforge does work in that isn't to be trusted, and all that keeps it in them: a
// site's own components are drawn in one (6.23, ADR 0028 point 2), and a picture someone else may
// have made is converted in another (#2861). Each setting closes a way out that was tried with it
// off (#2161): the E2E spec `component-view.spec.ts` tries them all with a component on each system.

/**
 * The page's policy, sent with every answer of its scheme, so a worker or a frame made from one has
 * it too. `sandbox` gives the page no origin, so it has no storage and leaves nothing for the next
 * one; it also stops dialogs, downloads and pop-ups.
 */
export const SEALED_POLICY = [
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

/** Where the page's network goes: a broadcast address, on which nothing can listen. */
const NOWHERE = "255.255.255.255:1";

/** A sealed window, as what works in it uses it; a fake in tests. */
export type SealedWindow = {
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
 * Opens a sealed window at its own address, `origin`, all of whose requests `respond` answers;
 * undefined when there are as many as there can be already.
 */
export type OpenSealedWindow = (
  origin: string,
  respond: (request: Request) => Promise<Response>,
) => SealedWindow | undefined;

/** What a kind of sealed window has of its own. */
export type SealedKind = {
  /** Its pages' scheme, registered before Electron is ready (`prepareRenderers`). */
  readonly scheme: string;
  /** A session for each there can be at once: no two share one, nor anything else has it. */
  readonly partitions: readonly string[];
};

/** A session a page is in, one at a time, and what answers that page. */
type Place = {
  readonly partition: string;
  /** Its session's set-up, by the first page here: done once, however many wait for it. */
  ready?: Promise<void>;
  page?: { readonly origin: string; readonly respond: (request: Request) => Promise<Response> };
};

const notFound = () => new Response(null, { status: 404 });

/** `respond`'s answer with what every answer of the scheme has. */
async function guarded(answer: Promise<Response>): Promise<Response> {
  const response = await answer;
  response.headers.set("content-security-policy", SEALED_POLICY);
  // The page has no origin, so its own scheme is another's to it. Only this session has the scheme.
  response.headers.set("access-control-allow-origin", "*");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("cache-control", "no-store");
  return response;
}

/** Sets `session` up for `place`'s pages: no permission, no network, and `scheme` alone. */
async function prepare(session: Session, place: Place, scheme: string): Promise<void> {
  hardenSession(session);
  session.webRequest.onBeforeRequest(({ url }, callback) => {
    const { page } = place;
    callback({ cancel: page === undefined || !url.startsWith(`${page.origin}/`) });
  });
  session.on("will-download", (event) => event.preventDefault());
  session.protocol.handle(scheme, (request) => {
    const { page } = place;
    const known = page !== undefined && request.url.startsWith(`${page.origin}/`);
    return guarded(known ? page.respond(request) : Promise.resolve(notFound()));
  });
  // What the filter never sees (WebRTC) has nowhere to go. `<-loopback>`: this computer included.
  await session.setProxy({
    mode: "fixed_servers",
    proxyRules: NOWHERE,
    proxyBypassRules: "<-loopback>",
  });
}

/** The window's settings, in `partition`: see {@link sealedWindows}. */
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
 * Opens `kind`'s windows: hidden, never shown, focused or in the taskbar, sandboxed and isolated,
 * with no preload, each in a session of its own that has no permission, no network and no scheme but
 * its kind's. Like every window they open no other (`hardenWebContents`), and unlike the rest they
 * go nowhere, not even to the editor's page.
 */
export function sealedWindows(
  electron: Pick<AppElectron, "BrowserWindow" | "session">,
  { scheme, partitions }: SealedKind,
  onLoadFailed: (error: unknown) => void,
): OpenSealedWindow {
  const places: readonly Place[] = partitions.map((partition) => ({ partition }));
  return (origin, respond) => {
    const place = places.find(({ page }) => page === undefined);
    if (place === undefined) return undefined;
    const page = { origin, respond };
    place.page = page;
    const { BrowserWindow, session } = electron;
    let window: BrowserWindow | undefined;
    let destroyed = false;
    let gone: (exitCode?: number) => void = () => undefined;

    const open = async () => {
      place.ready ??= prepare(session.fromPartition(place.partition), place, scheme);
      await place.ready;
      if (destroyed) return;
      window = new BrowserWindow(windowOptions(place.partition));
      // Before it loads: never taken for the editor's window, nor its crash for Webforge's.
      hiddenWindows.add(window);
      const { webContents } = window;
      sealedContents.add(webContents);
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
        if (place.page === page) delete place.page;
        if (window !== undefined && !window.isDestroyed()) window.destroy();
      },
    };
  };
}
