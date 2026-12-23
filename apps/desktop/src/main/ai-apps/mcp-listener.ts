import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import type { Readable } from "node:stream";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { PROOF_PATH, proofFor, SECRET } from "@webforge/mcp-bridge";
import { z } from "zod";
import { AI_INPUT_MAX_CHARS } from "../../shared/ipc/ai.js";
import { appIdInPath, MCP_HOST, MCP_PATH } from "./mcp-address.js";
import type { McpApp } from "./mcp-server.js";

/** The most a request's body may hold: an AI request's input, with room for its envelope. */
const MAX_BODY_BYTES = AI_INPUT_MAX_CHARS * 4 + 64 * 1024;

/** The most a challenge's body may hold: an app's id and a nonce. */
const MAX_CHALLENGE_BYTES = 1024;

/** A bridge's challenge: the app it's for, and a fresh nonce (ADR 0021). */
const challengeSchema = z.strictObject({
  app: z.string().min(1).max(64),
  nonce: z.string().regex(SECRET),
});

/** The most connections one app keeps at once: a new one ends its least recently used. */
export const MAX_SESSIONS_PER_APP = 4;

/** How long a connection lasts unused: a client that crashed never says it has gone. */
export const SESSION_IDLE_MS = 10 * 60_000;

/** How often idle connections are looked for, besides on each request and status. */
const SWEEP_EVERY_MS = 60_000;

/** The most challenges in flight at once (S28, #794); beyond it, 503. */
export const MAX_CHALLENGES_IN_FLIGHT = 16;

/** The most connections open at once: a few apps, each with a few, and room to spare. */
const MAX_CONNECTIONS = 64;

/** How long a request's headers, and the whole request, may take to arrive (S28). */
const HEADERS_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 30_000;

/** What the listener works with. */
export type McpListenerOptions = {
  /** The port to listen on: the remembered one, or 0 for any (tests). */
  readonly port: number;
  /** The paired app with id `appId`, which names its requests; undefined if none is. */
  readonly appOf: (appId: string) => Promise<McpApp | undefined>;
  /**
   * Who a request is when nothing names it (AIA-19): any program on this computer, as *Unlisted AI
   * app*.
   */
  readonly unlisted: McpApp;
  /** The server proof of the paired app `appId`, which its bridge checks; `null` if none. */
  readonly proofOf: (appId: string) => Promise<string | null>;
  /** A paired app's connection has started: its first claims its pairing. */
  readonly connected: (app: McpApp) => void;
  /** What an app Webforge doesn't have is told, in the error its client shows. */
  readonly notPaired: string;
  /** The MCP server for one connection of `app` (`createMcpServer`). */
  readonly serverFor: (app: McpApp) => Server;
  /** The time, for tests. */
  readonly now?: () => number;
};

/** A listener started by {@link startMcpListener}. */
export type McpListener = {
  /** The port it listens on. */
  readonly port: number;
  /** The ids of the apps with a connection now, for the status indicator. */
  connectedApps(): readonly string[];
  /** Ends `appId`'s connections: it was removed (ADR 0021). */
  disconnect(appId: string): Promise<void>;
  /** Stops listening, ending every connection. */
  close(): Promise<void>;
};

/** One MCP session: its transport and server, the app it's for, and when it was last used. */
type Session = {
  readonly transport: StreamableHTTPServerTransport;
  readonly server: Server;
  readonly app: McpApp;
  lastUsed: number;
};

/** Answers `status` with nothing more: no detail of why reaches a caller. */
function refuse(res: ServerResponse, status: number): void {
  res.writeHead(status, { "content-type": "text/plain" }).end();
}

/**
 * Answers that the app isn't paired (#2651): 404, with a JSON-RPC error whose `message` its client
 * may show. Only for an id the caller gave: it says nothing the caller didn't know.
 */
function notPaired(res: ServerResponse, message: string): void {
  res
    .writeHead(404, { "content-type": "application/json" })
    .end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message } }));
}

/**
 * `req`'s body as JSON, or why not: too large (413), not JSON (400).
 *
 * Past the cap it keeps reading to the end, keeping nothing, and only then says 413. Answering
 * sooner closes the socket with the rest of the body unread, which resets the connection: on macOS
 * the reset reaches the caller before the answer does, so it sees `ECONNRESET`, not 413 (#2701).
 * The reading needs no byte limit of its own: the listener is loopback-only, and the server's
 * `requestTimeout` ends a request that takes too long. The same bound covers a challenge, whose
 * 1 KB body is read before it's checked.
 */
export function bodyOf(
  req: Readable,
  max = MAX_BODY_BYTES,
): Promise<{ readonly json: unknown } | number> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) chunks.length = 0;
      else chunks.push(chunk);
    });
    req.on("error", () => resolve(400));
    req.on("end", () => {
      if (size > max) return resolve(413);
      try {
        resolve({ json: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
      } catch {
        resolve(400);
      }
    });
  });
}

/**
 * Starts the MCP server's loopback listener (4.9, ADR 0021) on the literal `127.0.0.1`. Before
 * the SDK sees a request, it refuses:
 * - one with an `Origin` header (a browser page is never a client), or a `Host` other than
 *   `127.0.0.1:<port>` (DNS rebinding), with 403;
 * - another path than {@link MCP_PATH}, `/mcp/<id>` or {@link PROOF_PATH}, with 404;
 * - an app Webforge doesn't have, with 404 and "not paired";
 * - a body over its cap (413) or not JSON (400);
 * - a session that isn't the caller's app's, with 404, as an unknown one is.
 *
 * No request needs a key (AIA-19, ADR 0021's amendment): an `Authorization` header is ignored.
 * What names a request's app:
 * - on a connection where a bridge's challenge for a paired app was just answered, that app;
 * - at `/mcp/<id>`, the paired app with that id;
 * - otherwise, {@link McpListenerOptions.unlisted}: any program on this computer.
 * A paired app that's gone, by either, is "not paired", never unlisted.
 *
 * A bridge's challenge at {@link PROOF_PATH} is answered with HMAC-SHA256 of its nonce and this
 * address under the app's server proof, which proves to the bridge that it is Webforge answering
 * before it sends anything. An app Webforge doesn't have is answered "not paired": with no key, an
 * app's id grants nothing, so no decoy hides which there are.
 *
 * Every caller gets little of the listener's time (S28, #794): at most
 * {@link MAX_CHALLENGES_IN_FLIGHT} challenges in flight (503 beyond), at most
 * {@link MAX_CONNECTIONS} connections, and a request's headers and body must arrive in time.
 *
 * Each app keeps at most {@link MAX_SESSIONS_PER_APP} connections, and one unused for
 * {@link SESSION_IDLE_MS} ends: a client that crashed never ends its own. Every unlisted caller is
 * one app, so they share one cap (ADR 0021). Nothing of a request is logged.
 */
export async function startMcpListener(options: McpListenerOptions): Promise<McpListener> {
  const sessions = new Map<string, Session>();
  const now = options.now ?? Date.now;
  let host = "";
  /** Challenges in flight. */
  let challenges = 0;
  /**
   * The app each connection's bridge checked, by the challenge answered on it: the bridge sends its
   * messages on the connection it checked, so they're that app's (AIA-19).
   */
  const checked = new WeakMap<Socket, string>();

  const endSession = async (id: string) => {
    const session = sessions.get(id);
    if (session === undefined) return;
    sessions.delete(id);
    await session.server.close().catch(() => undefined);
  };

  /** Ends the connections unused for {@link SESSION_IDLE_MS}. */
  const sweep = () => {
    const at = now();
    for (const [id, session] of sessions) {
      if (at - session.lastUsed >= SESSION_IDLE_MS) void endSession(id);
    }
  };

  /** Keeps `app`'s connections under the cap, ending its least recently used. */
  const makeRoom = (app: McpApp) => {
    const own = [...sessions].filter(([, session]) => session.app.id === app.id);
    own.sort(([, a], [, b]) => a.lastUsed - b.lastUsed);
    for (const [id] of own.slice(0, Math.max(0, own.length - MAX_SESSIONS_PER_APP + 1))) {
      void endSession(id);
    }
  };

  /** Answers a bridge's challenge with the proof that this is Webforge (ADR 0021). */
  const answerChallenge = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== "POST") return refuse(res, 405);
    const read = await bodyOf(req, MAX_CHALLENGE_BYTES);
    if (typeof read === "number") return refuse(res, read);
    const challenge = challengeSchema.safeParse(read.json);
    if (!challenge.success) return refuse(res, 400);
    const { app, nonce } = challenge.data;
    const known = await options.proofOf(app);
    if (known === null) {
      // A connection checked for another app before is no longer that app's.
      checked.delete(req.socket);
      return notPaired(res, options.notPaired);
    }
    checked.set(req.socket, app);
    const proof = proofFor(known, host, nonce);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ proof }));
  };

  /**
   * The app `req` is from, or undefined for one that isn't paired: by the id its address `named`,
   * or the challenge its connection's bridge passed, or else unlisted.
   */
  const appFor = async (req: IncomingMessage, named: string | undefined) => {
    const id = named ?? checked.get(req.socket);
    if (id === undefined) return options.unlisted;
    return options.appOf(id);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    sweep();
    if (req.headers.origin !== undefined || req.headers.host !== host) return refuse(res, 403);
    const path = new URL(req.url ?? "/", "http://placeholder").pathname;
    if (path === PROOF_PATH) {
      if (challenges >= MAX_CHALLENGES_IN_FLIGHT) return refuse(res, 503);
      challenges += 1;
      try {
        return await answerChallenge(req, res);
      } finally {
        challenges -= 1;
      }
    }
    const named = appIdInPath(path);
    if (path !== MCP_PATH && named === undefined) return refuse(res, 404);
    const app = await appFor(req, named);
    if (app === undefined) return notPaired(res, options.notPaired);

    const header = req.headers["mcp-session-id"];
    const sessionId = typeof header === "string" ? header : undefined;
    let body: unknown;
    if (req.method === "POST") {
      const read = await bodyOf(req);
      if (typeof read === "number") return refuse(res, read);
      body = read.json;
    }
    if (sessionId !== undefined) {
      const session = sessions.get(sessionId);
      if (session === undefined || session.app.id !== app.id) return refuse(res, 404);
      session.lastUsed = now();
      await session.transport.handleRequest(req, res, body);
      return;
    }
    // A new connection starts with `initialize`, and nothing else does.
    if (req.method !== "POST" || !isInitializeRequest(body)) return refuse(res, 400);
    const server = options.serverFor(app);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (id) => {
        makeRoom(app);
        sessions.set(id, { transport, server, app, lastUsed: now() });
        options.connected(app);
      },
      onsessionclosed: (id) => endSession(id),
    });
    transport.onerror = () => undefined;
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  };

  const http = createServer(
    { headersTimeout: HEADERS_TIMEOUT_MS, requestTimeout: REQUEST_TIMEOUT_MS },
    (req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) refuse(res, 500);
        else res.end();
      });
    },
  );
  http.maxConnections = MAX_CONNECTIONS;
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(options.port, MCP_HOST, () => {
      http.off("error", reject);
      resolve();
    });
  });
  const sweeping = setInterval(sweep, SWEEP_EVERY_MS);
  sweeping.unref();
  const address = http.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;
  host = `${MCP_HOST}:${port}`;

  return {
    port,
    connectedApps() {
      sweep();
      return [...new Set([...sessions.values()].map(({ app }) => app.id))];
    },
    async disconnect(appId) {
      const ids = [...sessions].filter(([, { app }]) => app.id === appId).map(([id]) => id);
      await Promise.all(ids.map(endSession));
    },
    async close() {
      clearInterval(sweeping);
      await Promise.all([...sessions.keys()].map(endSession));
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
