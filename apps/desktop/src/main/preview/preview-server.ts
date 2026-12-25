import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { t } from "@webforge/i18n/main";
import { PREVIEW_STYLESHEET } from "@webforge/pipeline/light";
import { listenOnUsablePort } from "@webforge/publish/ports";
import { THEME_VALUES_MARKER } from "@webforge/themes";
import { z } from "zod";
import type { PreviewOutcome } from "../../shared/export-worker-protocol.js";
import { LIVE_RELOAD_SCRIPT } from "./preview-live-reload.js";

/** A build the preview shows: the worker's answer, the files that changed and those gone. */
export type PreviewBuild = Extract<PreviewOutcome, { type: "previewed" }>;

/** Where the server listens: this computer only, or the local network too, for a phone. */
export type PreviewScope = "local" | "network";

/**
 * The preview server (3.2, F-PV-1): serves the open site's latest preview build from memory, and
 * tells the browsers showing it what changed, over server-sent events.
 */
export type PreviewServer = {
  /**
   * Listens on `scope`, once for each, resolving the port it listens on there: this computer
   * (`127.0.0.1`), or for a phone the one address `host` on the local network, never every
   * network the computer is on. A new `host` for the network (another Wi-Fi) listens there instead.
   */
  listen(scope: PreviewScope, host?: string): Promise<number>;
  /** Stops listening on `scope`, closing its connections: Stop Phone Preview. */
  stop(scope: PreviewScope): Promise<void>;
  /**
   * The path every URL on this computer starts with: a secret, so a site another tab opens can't
   * read the preview.
   */
  readonly base: string;
  /**
   * The path every URL a phone opens starts with: another secret, a new one each time the phone's
   * listener starts (S9), so an address given out before opens nothing. None while it's stopped.
   */
  phoneBase(): string | undefined;
  /**
   * Calls `listener` when the phone's listener stops by itself: no phone asked for anything, nor
   * kept a page open, for a while (S9).
   */
  onPhoneStopped(listener: () => void): void;
  /** Takes a build: its files are served from now on, and the browsers told what changed. */
  update(build: PreviewBuild): void;
  /**
   * Takes a version's build (Version History's Preview, 4.6): served on this computer under
   * {@link VERSION_PATH}, as it is, without the live reload script, so the editor's changes never
   * reach it, until another version's replaces it.
   */
  showVersion(build: PreviewBuild): void;
  /**
   * Takes the build a page is drawn from, as an image or a PDF (5.22): served on this computer
   * under {@link CAPTURE_PATH}, as it is, without the live reload script, until it's taken away
   * (`undefined`) or another replaces it.
   */
  showCapture(build: PreviewBuild | undefined): void;
  /** Takes the editor to `page` (`about.html`): the browsers showing another page go there. */
  show(page: string): void;
  /**
   * A build failed: pages waiting for one are answered at once. With a `message`, which says what
   * the person can fix (#2859), every page asked for gets it until a build works; a page already
   * open stays as it is. Without one, the last good build is still served, and before the first a
   * page is told it isn't ready.
   */
  failed(message?: string): void;
  /** How many browsers are showing the preview now. */
  watching(): number;
  /**
   * Called when a browser starts showing the preview, so the latest edits can be built; returns
   * whether a build is under way, which a page asked for while there's a problem waits for.
   */
  onWatch(listener: () => boolean): void;
  /** Stops listening, closing every connection. */
  close(): Promise<void>;
};

/**
 * Where a version's preview is served, under the base: in the server's own `__webforge/`, which no
 * page of a site can be in.
 */
export const VERSION_PATH = "__webforge/version/";

/** Where the page drawn as an image or a PDF is served from (5.22), beside a version's. */
export const CAPTURE_PATH = "__webforge/capture/";

/** Content types by extension; anything else is served as bytes. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json",
  webmanifest: "application/manifest+json",
  xml: "application/xml",
  txt: "text/plain; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  woff2: "font/woff2",
  pdf: "application/pdf",
};

const contentTypeOf = (path: string) =>
  CONTENT_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

/**
 * Sent with every answer: never kept, never sniffed, the preview's address never passed on. The
 * built files are kept by this browser only, and checked each time ({@link FILE_HEADERS}).
 */
const COMMON_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
} as const;

/**
 * A built file's: kept by this browser only (`private`, never a proxy's cache), and checked with
 * the server each time it's used (its version as its ETag), so a reloaded page fetches only what
 * changed: a 304 for the rest.
 */
const FILE_HEADERS = { ...COMMON_HEADERS, "Cache-Control": "private, no-cache" } as const;

/**
 * The theme's values `after` ends with, if they are all that changed from `before`: both
 * stylesheets the same up to {@link THEME_VALUES_MARKER} (3.2). A browser takes them in place,
 * with nothing to download.
 */
export function changedValues(before: string, after: string): string | undefined {
  const from = before.lastIndexOf(THEME_VALUES_MARKER);
  const to = after.lastIndexOf(THEME_VALUES_MARKER);
  if (from === -1 || to === -1 || before.slice(0, from) !== after.slice(0, to)) return undefined;
  return after.slice(to);
}

/** How long a page asked for waits for a build, where it needs one, before giving up. */
const BUILD_WAIT_MS = 120_000;

/** How often an open event stream is told the server is still there (a phone may drop it). */
const KEEP_ALIVE_MS = 20_000;

/** How long the phone's listener stays on with no request and no page open on it (S9). */
const PHONE_IDLE_MS = 10 * 60_000;

/** A new secret base path: `/<32 hex digits>/`. */
const newBase = () => `/${randomBytes(16).toString("hex")}/`;

/** A listener: its server, port and address, the base its URLs start with, its idle timer. */
type Listener = {
  readonly server: Server;
  readonly port: Promise<number>;
  readonly host: string;
  readonly base: string;
  idle?: ReturnType<typeof setTimeout>;
};

/**
 * The `Host` a request to a listener on `address` and `port` may name (S24): its own address, and
 * on this computer `localhost` too. A page elsewhere that points its own name at the preview's
 * address (DNS rebinding) names its own, and is refused before the base is looked at.
 */
const hostsFor = (scope: PreviewScope, address: string, port: number) =>
  scope === "local" ? [`${address}:${port}`, `localhost:${port}`] : [`${address}:${port}`];

/** The file a request's path names: a folder's `index.html`. */
const pageFile = (path: string) => (path === "" || path.endsWith("/") ? `${path}index.html` : path);

/**
 * `html` with the live reload script before its `</body>`, or at its end: it follows the editor,
 * swapping the stylesheet in place, reloading a changed page or going to the page shown. `stamp`
 * is the version the page is served at, which the script sends back when it connects (#2521).
 */
function withLiveReload(html: string, base: string, stamp: number): string {
  const tag = `<script src="${base}__webforge/live.js" data-base="${base}" data-version="${stamp}" defer></script>`;
  const at = html.toLowerCase().lastIndexOf("</body>");
  return at === -1 ? `${html}${tag}` : `${html.slice(0, at)}${tag}${html.slice(at)}`;
}

/**
 * What a page's live reload script says when it connects (#2521): its page, and the version it
 * was served at. Anything else is a version of 0, so the page reloads once, and a page the server
 * doesn't know is checked against the stylesheet and the changes that reload every page alone.
 */
const watchedSchema = z.object({
  page: z.string().catch(""),
  v: z
    .string()
    .regex(/^\d{1,15}$/)
    .transform(Number)
    .catch(0),
  /** The person came to it by Back or Forward (#2531). */
  back: z.literal("1").optional().catch(undefined),
});

/** What a `css` event says: the stylesheet to take in place. */
const SWAP_STYLESHEET = { href: PREVIEW_STYLESHEET };

/** One server-sent event, as written to a page's stream. */
const eventMessage = (event: string, data: unknown) =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * The preview server (3.2). It serves only the files of the latest build, by their exact paths,
 * under a secret base path (`/<32 hex digits>/`), so a site another tab opens can't read the
 * preview, nor a device on the network that wasn't given its link; and nothing from disk. Each
 * listener has its own base, the phone's a new one each time it starts, and answers only requests
 * naming its own address (S9, S24). The phone's stops by itself after `phoneIdleMs` unused. Pages
 * get the live reload script; `__webforge/events` is the stream of what changed. Until the first
 * build, a page asked for waits for it; after one that failed for something the person can fix,
 * pages say what (#2859).
 */
export function createPreviewServer(
  options: { readonly phoneIdleMs?: number } = {},
): PreviewServer {
  const phoneIdleMs = options.phoneIdleMs ?? PHONE_IDLE_MS;
  const base = newBase();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let files = new Map<string, Uint8Array>();
  /** The files of the version previewed last, if any (4.6). */
  let versionFiles = new Map<string, Uint8Array>();
  /** The files of the site as a page of it is drawn, while it is (5.22). */
  let captureFiles = new Map<string, Uint8Array>();
  // Each file's version, its ETag: a number that only ever goes up while the server runs. A
  // removed file's is its removal's, so a browser still showing a removed page is behind.
  const versions = new Map<string, number>();
  let version = 0;
  /** The version of the last change that reloaded every page: an asset's, or a full build's. */
  let everything = 0;
  let built = false;
  /** What stopped the last build, in words for the person who can fix it (#2859). */
  let problem: string | undefined;
  /** The pages waiting for a build, each answered with it, or with why there is none. */
  const waiting = new Set<(ready: boolean) => void>();
  /** The page the editor showed last, and how many times it has shown one (#2531). */
  let shown = { page: "", count: 0 };
  /** What {@link shown}'s count was when each page was last asked for. */
  const askedAt = new Map<string, number>();
  /** The open event streams, each with the listener it came through. */
  const streams = new Map<ServerResponse, Listener>();
  const watchers = new Set<() => boolean>();
  const phoneStopped = new Set<() => void>();
  const servers = new Map<PreviewScope, Listener>();

  /** Stops `listener`, closing every connection to it. */
  const closeServer = (listener: Listener) =>
    new Promise<void>((resolve) => {
      clearTimeout(listener.idle);
      listener.server.close(() => resolve());
      listener.server.closeAllConnections();
    });

  /**
   * (Re)starts the phone's idle timer: when it runs out with no page open through it, the phone's
   * listener stops, and those listening are told.
   */
  const stillUsed = (phone: Listener) => {
    clearTimeout(phone.idle);
    phone.idle = setTimeout(() => {
      if (servers.get("network") !== phone) return;
      if ([...streams.values()].includes(phone)) {
        stillUsed(phone);
        return;
      }
      // Told before it closes, so a phone listener started after the notice is never taken for it.
      servers.delete("network");
      for (const listener of phoneStopped) listener();
      void closeServer(phone);
    }, phoneIdleMs);
  };

  const send = (event: string, data: unknown) => {
    const message = eventMessage(event, data);
    for (const stream of streams.keys()) stream.write(message);
  };

  /**
   * The version of the last change that reloads a page (#2521): its own, or one that reloaded
   * every page. A page not known (or not given) has the second only.
   */
  const pageVersion = (page: string) => Math.max(everything, versions.get(page) ?? 0);
  const stylesheetVersion = () => versions.get(PREVIEW_STYLESHEET) ?? 0;

  /**
   * The version a page served now is up to date with (#2521): the later of its own and the
   * stylesheet's. It is the page's ETag too, so a page whose stamp is behind is served afresh,
   * never from the browser's cache with the old stamp, which would be told to catch up forever.
   */
  const stampOf = (page: string) => Math.max(pageVersion(page), stylesheetVersion());

  /** Tells the watchers a browser shows the preview; whether a build is under way for it. */
  const watched = () => [...watchers].map((watcher) => watcher()).includes(true);

  const answerWaiting = (ready: boolean) => {
    for (const answer of [...waiting]) answer(ready);
  };

  /** Why there's no page: plain text, as it can hold a name the person typed. */
  const noPage = (response: ServerResponse) => {
    response.writeHead(503, { ...COMMON_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    response.end(problem ?? t("preview.notReady"));
  };

  const notFound = (response: ServerResponse) => {
    response.writeHead(404, { ...COMMON_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
    response.end(t("preview.notFound"));
  };

  const serveFile = (
    path: string,
    listener: Listener,
    request: IncomingMessage,
    response: ServerResponse,
    head: boolean,
  ) => {
    const data = files.get(path);
    if (data === undefined) {
      notFound(response);
      return;
    }
    const type = contentTypeOf(path);
    const html = type.startsWith("text/html");
    const stamp = html ? stampOf(path) : (versions.get(path) ?? 0);
    const etag = `"${stamp}"`;
    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304, { ...FILE_HEADERS, ETag: etag });
      response.end();
      return;
    }
    const body = html
      ? encoder.encode(withLiveReload(decoder.decode(data), listener.base, stamp))
      : data;
    response.writeHead(200, {
      ...FILE_HEADERS,
      ETag: etag,
      "Content-Type": type,
      "Content-Length": body.byteLength,
    });
    response.end(head ? undefined : body);
  };

  const openStream = (
    listener: Listener,
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ) => {
    response.writeHead(200, {
      ...COMMON_HEADERS,
      "Content-Type": "text/event-stream; charset=utf-8",
      Connection: "keep-alive",
    });
    // A dropped stream comes back after a second.
    response.write("retry: 1000\n\n");
    // A page that connects behind what is built catches up at once (#2521): one reloading as the
    // next build landed missed what that build sent, as nothing was listening then. Told to this
    // browser alone: a page behind its own changes reloads; one behind the stylesheet alone (it
    // loaded during a colour drag, say) swaps it, so a drag never keeps a page reloading.
    const { page, v, back } = watchedSchema.parse(Object.fromEntries(url.searchParams));
    // The editor showed another page after this one was asked for, before it could be told (#2531):
    // it goes there, which is all it needs. A visitor who has followed a link since asked for their
    // page after that, so they stay. One who came Back may have it from their browser with nothing
    // asked, so they stay too.
    const missedShow = back === undefined && (askedAt.get(page) ?? shown.count) < shown.count;
    if (missedShow && shown.page !== page) {
      response.write(eventMessage("show", { page: shown.page }));
    } else if (pageVersion(page) > v)
      response.write(eventMessage("reload", { pages: [], all: true }));
    else if (stylesheetVersion() > v) response.write(eventMessage("css", SWAP_STYLESHEET));
    streams.set(response, listener);
    const alive = setInterval(() => response.write(": alive\n\n"), KEEP_ALIVE_MS);
    request.on("close", () => {
      clearInterval(alive);
      streams.delete(response);
    });
    watched();
  };

  const handle = (
    scope: PreviewScope,
    listener: Listener,
    request: IncomingMessage,
    response: ServerResponse,
  ) => {
    const { port } = listener.server.address() as AddressInfo;
    const host = request.headers.host?.toLowerCase() ?? "";
    if (!hostsFor(scope, listener.host, port).includes(host)) {
      response.writeHead(421, { ...COMMON_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
      response.end();
      return;
    }
    const head = request.method === "HEAD";
    if (request.method !== "GET" && !head) {
      response.writeHead(405, { ...COMMON_HEADERS, Allow: "GET, HEAD" });
      response.end();
      return;
    }
    const url = new URL(request.url ?? "/", "http://preview");
    if (!url.pathname.startsWith(listener.base)) {
      notFound(response);
      return;
    }
    // A request with the phone's secret: a phone is still using it.
    if (scope === "network") stillUsed(listener);
    let path: string;
    try {
      path = decodeURIComponent(url.pathname.slice(listener.base.length));
    } catch {
      notFound(response);
      return;
    }
    if (path === "__webforge/live.js") {
      response.writeHead(200, {
        ...COMMON_HEADERS,
        "Content-Type": "text/javascript; charset=utf-8",
      });
      response.end(head ? undefined : LIVE_RELOAD_SCRIPT);
      return;
    }
    if (path === "__webforge/events") {
      openStream(listener, request, response, url);
      return;
    }
    const held = path.startsWith(VERSION_PATH)
      ? { prefix: VERSION_PATH, files: versionFiles }
      : path.startsWith(CAPTURE_PATH)
        ? { prefix: CAPTURE_PATH, files: captureFiles }
        : undefined;
    if (held !== undefined) {
      // A version, or the page drawn, is served on this computer only.
      const file = pageFile(path.slice(held.prefix.length));
      const data = scope === "local" ? held.files.get(file) : undefined;
      if (data === undefined) {
        notFound(response);
        return;
      }
      response.writeHead(200, {
        ...COMMON_HEADERS,
        "Content-Type": contentTypeOf(file),
        "Content-Length": data.byteLength,
      });
      response.end(head ? undefined : data);
      return;
    }
    const wanted = pageFile(path);
    // As it's asked for, before any wait: the editor may show another page while it's held (#2531).
    const asked = shown.count;
    const serve = () => {
      // Only a page there is, so what's kept is never more than the site's pages.
      if (!head && wanted.endsWith(".html") && files.has(wanted)) askedAt.set(wanted, asked);
      serveFile(wanted, listener, request, response, head);
    };
    // A problem is looked at before the browser's own copy of the page can be called current (a
    // 304). What an open page shows, its images and styles, is served all the same.
    if (built && (problem === undefined || !wanted.endsWith(".html"))) {
      serve();
      return;
    }
    // Before the first build, or once edits may have fixed the problem: wait for the build, then
    // answer; a browser opened at once gets its page. With nothing to build, the problem stands.
    if (!watched() && problem !== undefined) {
      noPage(response);
      return;
    }
    const answer = (ready: boolean) => {
      clearTimeout(timer);
      waiting.delete(answer);
      if (ready) serve();
      else noPage(response);
    };
    const timer = setTimeout(() => answer(false), BUILD_WAIT_MS);
    waiting.add(answer);
    request.on("close", () => {
      clearTimeout(timer);
      waiting.delete(answer);
    });
  };

  /** Tells the browsers what `build` `changed`, whose `stylesheet` was the one before it. */
  const tellBrowsers = (
    build: PreviewBuild,
    changed: readonly string[],
    stylesheet: Uint8Array | undefined,
  ) => {
    if (changed.length === 0) return;
    if (changed.every((path) => path === PREVIEW_STYLESHEET)) {
      // The theme's values alone (a colour, a size): sent as they are, nothing to download.
      const next = files.get(PREVIEW_STYLESHEET);
      const values =
        stylesheet === undefined || next === undefined
          ? undefined
          : changedValues(decoder.decode(stylesheet), decoder.decode(next));
      if (values !== undefined) send("values", { css: values });
      else send("css", SWAP_STYLESHEET);
      return;
    }
    // Pages that changed reload; anything else (an image, the script) reloads every page.
    const pages = changed.filter((path) => path.endsWith(".html"));
    const assets = changed.some((path) => !path.endsWith(".html") && path !== PREVIEW_STYLESHEET);
    const all = build.full || assets;
    if (all) everything = version;
    send("reload", { pages, all });
    // The stylesheet changed with some pages: the pages that don't reload take it in place.
    if (!all && changed.includes(PREVIEW_STYLESHEET)) send("css", SWAP_STYLESHEET);
  };

  return {
    base,
    phoneBase: () => servers.get("network")?.base,
    onPhoneStopped(listener) {
      phoneStopped.add(listener);
    },
    async listen(scope, host) {
      // This computer only, unless a phone is to open it: then the one local address chosen,
      // never a VPN's or another adapter's.
      const address = scope === "local" ? "127.0.0.1" : host;
      if (address === undefined) throw new Error("A network preview needs its address");
      const running = servers.get(scope);
      if (running !== undefined && running.host === address) return running.port;
      if (running !== undefined) {
        servers.delete(scope);
        await closeServer(running);
      }
      const server = createServer((request, response) =>
        handle(scope, listener, request, response),
      );
      // A port the browser opens: never one it refuses (#1492).
      const port = listenOnUsablePort(server, address);
      // This computer's base stays; the phone's is new each time its listener starts (S9).
      const listener: Listener = {
        server,
        port,
        host: address,
        base: scope === "local" ? base : newBase(),
      };
      servers.set(scope, listener);
      if (scope === "network") stillUsed(listener);
      port.catch(() => {
        if (servers.get(scope) === listener) servers.delete(scope);
      });
      return port;
    },
    async stop(scope) {
      const running = servers.get(scope);
      if (running === undefined) return;
      servers.delete(scope);
      await closeServer(running);
    },
    update(build) {
      const stylesheet = files.get(PREVIEW_STYLESHEET);
      if (build.full) files = new Map();
      for (const { path, data } of build.changed) files.set(path, data);
      for (const path of build.removed) files.delete(path);
      const changed = [...build.changed.map((file) => file.path), ...build.removed];
      // A removed page's version moves on too: one served before is behind (#2521).
      for (const path of changed) versions.set(path, ++version);
      problem = undefined;
      if (built) tellBrowsers(build, changed, stylesheet);
      built = true;
      answerWaiting(true);
    },
    showVersion(build) {
      versionFiles = new Map(build.changed.map(({ path, data }) => [path, data]));
    },
    showCapture(build) {
      captureFiles = new Map(build?.changed.map(({ path, data }) => [path, data]));
    },
    show(page) {
      shown = { page, count: shown.count + 1 };
      send("show", { page });
    },
    failed(message) {
      problem = message;
      answerWaiting(false);
    },
    watching: () => streams.size,
    onWatch(listener) {
      watchers.add(listener);
    },
    async close() {
      answerWaiting(false);
      for (const stream of streams.keys()) stream.end();
      streams.clear();
      const stopping = [...servers.values()];
      servers.clear();
      await Promise.all(stopping.map(closeServer));
    },
  };
}
