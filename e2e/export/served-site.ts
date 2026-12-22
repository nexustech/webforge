import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import type { Duplex } from "node:stream";
import { listenOnUsablePort } from "@webforge/publish/ports";

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".pdf": "application/pdf",
  ".webmanifest": "application/manifest+json",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

/**
 * The origins of the sites this worker serves while they're open, which every export test lets
 * through though it blocks every other address outside the computer (`outsideRequests`, #1983).
 */
const servedOrigins = new Set<string>();

/** Whether `origin` is a site this worker serves (`http://127.0.0.1:<port>`). */
export function isServedOrigin(origin: string): boolean {
  return servedOrigins.has(origin);
}

/**
 * What a served site sends a WebSocket once it has opened (#2647): a socket Playwright mocks opens
 * too, but never gets this, so a test can tell one that reached the site.
 */
export const SERVED_GREETING = "served";

/** The value RFC 6455 adds to a WebSocket's key to make the server's answer. */
const WEBSOCKET_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/**
 * Opens a WebSocket asked of the site, and sends it {@link SERVED_GREETING} in one text frame
 * (#2647). Nothing more: it never reads what the page sends.
 */
function acceptWebSocket(key: string, socket: Duplex): void {
  const accept = createHash("sha1").update(`${key}${WEBSOCKET_GUID}`).digest("base64");
  const answer = [
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${accept}`,
    "",
    "",
  ].join("\r\n");
  const greeting = Buffer.from(SERVED_GREETING);
  // A final text frame (0x81), unmasked as a server's are, its length in the one byte under 126.
  const frame = Buffer.concat([Buffer.from([0x81, greeting.length]), greeting]);
  socket.write(Buffer.concat([Buffer.from(answer), frame]));
}

/** An exported site served over http on this computer, as a host would serve it. */
export type ServedSite = {
  /** `http://127.0.0.1:<port>`. */
  readonly origin: string;
  close(): Promise<void>;
};

/**
 * Serves the export in `dir` on a free port of `127.0.0.1`, only its own files. A missing address
 * gets `404.html` with status 404, as hosts serve a site's "Page not found" page (F-ED-20), at any
 * depth.
 */
export async function serveSite(dir: string): Promise<ServedSite> {
  const server = createServer((request, response) => {
    const path = normalize(new URL(request.url ?? "/", "http://site").pathname.slice(1));
    // Only files of the export: nothing above its folder.
    if (path.split(sep).includes("..")) {
      response.writeHead(403).end();
      return;
    }
    readFile(join(dir, path === "." ? "index.html" : path)).then(
      (body) => {
        const type = TYPES[extname(path)] ?? "application/octet-stream";
        response.writeHead(200, { "content-type": type }).end(body);
      },
      () =>
        readFile(join(dir, "404.html")).then(
          (body) => response.writeHead(404, { "content-type": TYPES[".html"] }).end(body),
          () => response.writeHead(404).end(),
        ),
    );
  });
  // A WebSocket the site is asked for opens, as one a host served would (#2647): the export tests'
  // block lets a served site's own sockets through.
  const sockets = new Set<Duplex>();
  server.on("upgrade", (request, socket) => {
    const key = request.headers["sec-websocket-key"];
    if (typeof key !== "string") {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    // A page that goes resets its socket: nothing to report.
    socket.on("error", () => undefined);
    acceptWebSocket(key, socket);
  });
  // A port the browser opens: never one it refuses (#1492).
  const port = await listenOnUsablePort(server, "127.0.0.1");
  const origin = `http://127.0.0.1:${port}`;
  servedOrigins.add(origin);
  return {
    origin,
    // The browser keeps its connections open for its next request, and `close` would wait for
    // them, as long as the browser cares to: it ends them first. An opened WebSocket is no longer
    // one of the server's connections, so it's ended on its own, while its origin is still served.
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        servedOrigins.delete(origin);
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
