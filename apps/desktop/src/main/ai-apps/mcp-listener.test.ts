import { randomUUID } from "node:crypto";
import { Agent, request } from "node:http";
import { networkInterfaces } from "node:os";
import { PassThrough } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { PROOF_PATH, proofFor, runBridge } from "@webforge/mcp-bridge";
import { usablePort } from "@webforge/publish/ports";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MCP_HOST, MCP_PATH } from "./mcp-address.js";
import {
  bodyOf,
  MAX_CHALLENGES_IN_FLIGHT,
  MAX_SESSIONS_PER_APP,
  type McpListener,
  type McpListenerOptions,
  SESSION_IDLE_MS,
  startMcpListener,
} from "./mcp-listener.js";
import { createMcpServer, type McpApp } from "./mcp-server.js";

const CLAUDE: McpApp = { id: "6f1c1b8e-6a43-4f53-9a0b-4a4f8f3c2d11", name: "Claude" };
const CURSOR: McpApp = { id: "0b7e4c2a-1d3f-4e5a-8b6c-7d8e9f0a1b2c", name: "Cursor" };
const UNLISTED: McpApp = { id: "unlisted", name: "Unlisted AI app" };
const NOT_PAIRED = "Webforge doesn't have this app. Add it again in AI apps.";

/** The paired apps, which a test may remove one of. */
let paired: Map<string, McpApp>;
/** Each paired app's server proof, which its bridge checks the server by. */
const PROOFS: Readonly<Record<string, string>> = {
  [CLAUDE.id]: "p".repeat(43),
  [CURSOR.id]: "q".repeat(43),
};
/** The apps whose connections started, in order. */
let connected: McpApp[];

let listener: McpListener;
/** The listener's time, which a test moves on. */
let time = 0;
/** The agents a test kept a connection open with. */
const agents: Agent[] = [];
afterEach(async () => {
  for (const agent of agents.splice(0)) agent.destroy();
  await listener.close();
  time = 0;
});

async function start(change: Partial<McpListenerOptions> = {}): Promise<McpListener> {
  paired = new Map([
    [CLAUDE.id, CLAUDE],
    [CURSOR.id, CURSOR],
  ]);
  connected = [];
  listener = await startMcpListener({
    // A port the MCP client's fetch reaches: never one it refuses (#1492).
    port: await usablePort(),
    now: () => time,
    appOf: async (id) => paired.get(id),
    unlisted: UNLISTED,
    proofOf: async (id) => (paired.has(id) ? (PROOFS[id] ?? null) : null),
    connected: (app) => {
      connected.push(app);
    },
    notPaired: NOT_PAIRED,
    serverFor: (app) =>
      createMcpServer({ name: "Webforge", version: "1" }, app, async () => ({
        status: "done",
        data: {},
      })),
    ...change,
  });
  return listener;
}

const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  },
});
const LIST = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" });

/** `app`'s own address's path, as an app that connects directly reaches it. */
const own = (app: McpApp) => `${MCP_PATH}/${app.id}`;

/** What `127.0.0.1:<port>` answers a raw request: its status, session id and body. */
function send(options: {
  readonly host?: string;
  readonly address?: string;
  readonly path?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly method?: string;
  /** The agent whose connection it goes on; a new connection without one. */
  readonly agent?: Agent | undefined;
}): Promise<{
  readonly status: number;
  readonly session: string | undefined;
  readonly body: string;
  /** Whether it went on a connection an earlier request had used. */
  readonly reused: boolean;
}> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: options.address ?? MCP_HOST,
        port: listener.port,
        path: options.path ?? MCP_PATH,
        method: options.method ?? "POST",
        agent: options.agent ?? false,
        headers: {
          host: options.host ?? `${MCP_HOST}:${listener.port}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...options.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const session = res.headers["mcp-session-id"];
          resolve({
            status: res.statusCode ?? 0,
            session: typeof session === "string" ? session : undefined,
            body: Buffer.concat(chunks).toString("utf8"),
            reused: req.reusedSocket,
          });
        });
      },
    );
    req.on("error", reject);
    req.end(options.body ?? INITIALIZE);
  });
}

/** The answer a client gets for an app Webforge doesn't have: 404, and a message it shows. */
const NOT_PAIRED_ANSWER = {
  status: 404,
  body: JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: NOT_PAIRED } }),
};

/** One connection, kept open between requests, as the bridge's agent keeps it. */
function oneConnection(): Agent {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  agents.push(agent);
  return agent;
}

describe("the MCP server's loopback listener (ADR 0021)", () => {
  it("names a request at a paired app's own address by that app, on the literal 127.0.0.1", async () => {
    await start();
    const answer = await send({ path: own(CLAUDE) });

    expect(answer.status).toBe(200);
    expect(answer.session).toBeTypeOf("string");
    expect(listener.connectedApps()).toEqual([CLAUDE.id]);
  });

  it("names a request at the bare address, with nothing to name it, the unlisted app (AIA-19)", async () => {
    await start();
    const answer = await send({});

    expect(answer.status).toBe(200);
    expect(listener.connectedApps()).toEqual([UNLISTED.id]);
    expect(connected).toEqual([UNLISTED]);
  });

  it("ignores an Authorization header: a request with one is served as one without (AIA-19)", async () => {
    await start();
    const bearer = { authorization: `Bearer ${"c".repeat(43)}` };

    expect((await send({ headers: bearer })).status).toBe(200);
    expect((await send({ path: own(CURSOR), headers: { authorization: "Basic x" } })).status).toBe(
      200,
    );

    expect(connected).toEqual([UNLISTED, CURSOR]);
  });

  it("answers an address whose id Webforge doesn't have that the app isn't paired, with a message its client shows", async () => {
    await start();

    const answer = await send({ path: `${MCP_PATH}/${randomUUID()}` });

    expect({ status: answer.status, body: answer.body }).toEqual(NOT_PAIRED_ANSWER);
    expect(listener.connectedApps()).toEqual([]);
    expect(connected).toEqual([]);
  });

  it("tells a paired app's connection that started it, once per connection", async () => {
    await start();
    const { session } = await send({ path: own(CLAUDE) });
    await send({
      path: own(CLAUDE),
      headers: { "mcp-session-id": session ?? "" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    await send({ path: own(CLAUDE), headers: { "mcp-session-id": session ?? "" }, body: LIST });
    // A refused request starts nothing.
    await send({ path: own(CURSOR), body: LIST });

    expect(connected).toEqual([CLAUDE]);
  });

  it("refuses a browser page, any other Host, and any other path, before asking who it is", async () => {
    await start();
    const path = own(CLAUDE);

    expect((await send({ path, headers: { origin: "https://example.com" } })).status).toBe(403);
    expect((await send({ path, headers: { origin: "null" } })).status).toBe(403);
    expect((await send({ path, host: `localhost:${listener.port}` })).status).toBe(403);
    expect((await send({ path, host: "127.0.0.1" })).status).toBe(403);
    expect((await send({ path: "/" })).status).toBe(404);
    expect((await send({ path: `${MCP_PATH}/not-an-id` })).status).toBe(404);
    expect((await send({ path: `${own(CLAUDE)}/more` })).status).toBe(404);
    expect(listener.connectedApps()).toEqual([]);
    expect(connected).toEqual([]);
  });

  it("refuses a body over its cap, one that isn't JSON, and anything but initialize to start", async () => {
    await start();
    const path = own(CLAUDE);

    expect((await send({ path, body: "x".repeat(2_000_000) })).status).toBe(413);
    expect((await send({ path, body: "{" })).status).toBe(400);
    expect((await send({ path, body: LIST })).status).toBe(400);
  });

  it("keeps each app's connection its own, the unlisted app's too, and cuts off a removed app", async () => {
    await start();
    const { session } = await send({ path: own(CLAUDE) });
    if (session === undefined) throw new Error("no session");
    const withSession = { "mcp-session-id": session };

    // Another paired app can't use Claude's connection, nor can a caller nothing names.
    expect((await send({ path: own(CURSOR), headers: withSession, body: LIST })).status).toBe(404);
    expect((await send({ headers: withSession, body: LIST })).status).toBe(404);

    await listener.disconnect(CLAUDE.id);
    paired.delete(CLAUDE.id);
    expect(listener.connectedApps()).toEqual([]);
    const after = await send({ path: own(CLAUDE), headers: withSession, body: LIST });
    expect({ status: after.status, body: after.body }).toEqual(NOT_PAIRED_ANSWER);
  });

  it("gives an app added again a new address, which connects, and says the old one isn't paired", async () => {
    await start();
    const again: McpApp = { id: randomUUID(), name: CLAUDE.name };
    paired.delete(CLAUDE.id);
    paired.set(again.id, again);

    expect((await send({ path: own(again) })).status).toBe(200);
    const old = await send({ path: own(CLAUDE) });
    expect({ status: old.status, body: old.body }).toEqual(NOT_PAIRED_ANSWER);
    expect(listener.connectedApps()).toEqual([again.id]);
  });

  it("keeps at most a few connections per app, ending the least recently used", async () => {
    await start();
    const sessions: string[] = [];
    for (let n = 0; n <= MAX_SESSIONS_PER_APP; n++) {
      time += 1_000;
      const { session } = await send({ path: own(CLAUDE) });
      if (session === undefined) throw new Error("no session");
      sessions.push(session);
    }
    const cursor = await send({ path: own(CURSOR) });

    const reached = async (id: string, app = CLAUDE) =>
      (await send({ path: own(app), headers: { "mcp-session-id": id }, body: LIST })).status;
    expect(await reached(sessions[0] ?? "")).toBe(404);
    for (const id of sessions.slice(1)) expect(await reached(id)).not.toBe(404);
    // Another app's connections don't count against Claude's.
    expect(await reached(cursor.session ?? "", CURSOR)).not.toBe(404);
  });

  it("ends a connection left unused, as a crashed client leaves it, and says so", async () => {
    await start();
    const { session } = await send({ path: own(CLAUDE) });
    expect(listener.connectedApps()).toEqual([CLAUDE.id]);

    time += SESSION_IDLE_MS;

    expect(listener.connectedApps()).toEqual([]);
    const after = await send({
      path: own(CLAUDE),
      headers: { "mcp-session-id": session ?? "" },
      body: LIST,
    });
    expect(after.status).toBe(404);
  });

  it("can't be reached from another computer: only 127.0.0.1 listens", async () => {
    await start();
    const others = Object.values(networkInterfaces())
      .flat()
      .filter((address) => address !== undefined && address.family === "IPv4" && !address.internal)
      .map((address) => address?.address ?? "");

    for (const address of others) {
      await expect(send({ address, path: own(CLAUDE) })).rejects.toThrow();
    }
  });

  it("serves an MCP client at its app's own address, with no key", async () => {
    await start();
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://${MCP_HOST}:${listener.port}${own(CLAUDE)}`),
    );
    const client = new Client({ name: "test", version: "1" });
    await client.connect(transport);

    expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    expect(listener.connectedApps()).toEqual([CLAUDE.id]);
    await client.close();
  });
});

describe("the listener's proof, which a bridge checks before it sends anything (ADR 0021)", () => {
  const nonce = "n".repeat(43);
  const challenge = (app: string, headers: Readonly<Record<string, string>> = {}, agent?: Agent) =>
    send({ path: PROOF_PATH, headers, body: JSON.stringify({ app, nonce }), agent });

  it("answers a challenge with the HMAC of its nonce and address under the app's proof", async () => {
    await start();
    const host = `${MCP_HOST}:${listener.port}`;

    const answer = await challenge(CLAUDE.id);

    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({
      proof: proofFor(PROOFS[CLAUDE.id] ?? "", host, nonce),
    });
    // Another app's is its own.
    expect(JSON.parse((await challenge(CURSOR.id)).body)).toEqual({
      proof: proofFor(PROOFS[CURSOR.id] ?? "", host, nonce),
    });
    expect(listener.connectedApps()).toEqual([]);
  });

  it("answers a challenge for an app it doesn't have that the app isn't paired, with no decoy (AIA-19)", async () => {
    await start();

    const answer = await challenge(randomUUID());

    expect({ status: answer.status, body: answer.body }).toEqual(NOT_PAIRED_ANSWER);
  });

  it("names the requests on the connection a challenge was answered on by its app, and no other connection's", async () => {
    await start();
    const agent = oneConnection();

    expect((await challenge(CLAUDE.id, {}, agent)).status).toBe(200);
    const checked = await send({ agent });
    // The same connection, as the bridge's agent keeps it.
    expect(checked.reused).toBe(true);
    expect(checked.status).toBe(200);
    expect(listener.connectedApps()).toEqual([CLAUDE.id]);

    // Another connection, with no challenge on it, is unlisted.
    expect((await send({})).status).toBe(200);
    expect(connected).toEqual([CLAUDE, UNLISTED]);
  });

  it("answers a checked connection's requests that the app isn't paired, at once, once it's removed", async () => {
    await start();
    const agent = oneConnection();
    expect((await challenge(CLAUDE.id, {}, agent)).status).toBe(200);

    paired.delete(CLAUDE.id);
    const after = await send({ agent });

    expect(after.reused).toBe(true);
    expect({ status: after.status, body: after.body }).toEqual(NOT_PAIRED_ANSWER);
    expect(listener.connectedApps()).toEqual([]);
    expect(connected).toEqual([]);
  });

  it("takes a connection's app away when a challenge on it names one it doesn't have", async () => {
    await start();
    const agent = oneConnection();
    expect((await challenge(CLAUDE.id, {}, agent)).status).toBe(200);

    expect((await challenge(randomUUID(), {}, agent)).status).toBe(404);
    const after = await send({ agent });

    expect(after.reused).toBe(true);
    expect(after.status).toBe(200);
    expect(listener.connectedApps()).toEqual([UNLISTED.id]);
  });

  it("checks a challenge as every request: Origin, Host, method, size and shape", async () => {
    await start();
    const body = JSON.stringify({ app: CLAUDE.id, nonce });

    expect((await challenge(CLAUDE.id, { origin: "https://example.com" })).status).toBe(403);
    expect(
      (await send({ path: PROOF_PATH, host: `localhost:${listener.port}`, body })).status,
    ).toBe(403);
    expect((await send({ path: PROOF_PATH, method: "PUT", body })).status).toBe(405);
    expect((await send({ path: PROOF_PATH, body: "{" })).status).toBe(400);
    expect(
      (await send({ path: PROOF_PATH, body: JSON.stringify({ app: CLAUDE.id, nonce: "short" }) }))
        .status,
    ).toBe(400);
    expect(
      (await send({ path: PROOF_PATH, body: JSON.stringify({ app: "x".repeat(2000), nonce }) }))
        .status,
    ).toBe(413);
  });

  /** What the bridge answers `messages` with, for app `app`, at the listener's bare address. */
  async function throughBridge(app: string, messages: readonly string[]) {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: string[] = [];
    output.on("data", (chunk: Buffer) => lines.push(...chunk.toString("utf8").split("\n")));
    const running = runBridge({
      input,
      output,
      config: {
        address: `http://${MCP_HOST}:${listener.port}${MCP_PATH}`,
        app,
        proof: PROOFS[app] ?? "p".repeat(43),
        messages: { unreachable: "u", notWebforge: "n", notPaired: NOT_PAIRED, failed: "f" },
      },
    });
    for (const message of messages) input.write(`${message}\n`);
    input.end();
    await running;
    return lines.filter((line) => line !== "").map((line) => JSON.parse(line));
  }

  it("lets a bridge with the app's proof through, named as its app, its tools listed", async () => {
    await start();

    const answers = await throughBridge(CLAUDE.id, [
      INITIALIZE,
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      LIST,
    ]);

    expect(answers.map(({ id }) => id)).toEqual([1, 2]);
    expect(answers[1].result.tools.length).toBeGreaterThan(0);
    expect(listener.connectedApps()).toEqual([CLAUDE.id]);
    expect(connected).toEqual([CLAUDE]);
  });

  it("has a removed app's bridge tell it to add the app again", async () => {
    await start();
    paired.delete(CLAUDE.id);

    const answers = await throughBridge(CLAUDE.id, [INITIALIZE]);

    expect(answers).toEqual([
      { jsonrpc: "2.0", id: 1, error: { code: -32000, message: NOT_PAIRED } },
    ]);
    expect(listener.connectedApps()).toEqual([]);
  });
});

describe("the listener under a flood of requests (S28, #794)", () => {
  it("answers at most 16 challenges at once, and 503 beyond, while a paired app still connects", async () => {
    const releases: (() => void)[] = [];
    let holding = true;
    await start({
      // Each challenge's proof is looked up slowly, until the test lets it go.
      proofOf: (id) =>
        holding
          ? new Promise((resolve) => {
              releases.push(() => resolve(PROOFS[id] ?? null));
            })
          : Promise.resolve(PROOFS[id] ?? null),
    });
    const challenge = () =>
      send({ path: PROOF_PATH, body: JSON.stringify({ app: CLAUDE.id, nonce: "n".repeat(43) }) });

    const waiting = Array.from({ length: MAX_CHALLENGES_IN_FLIGHT }, challenge);
    await vi.waitFor(() => expect(releases).toHaveLength(MAX_CHALLENGES_IN_FLIGHT));
    expect((await challenge()).status).toBe(503);
    expect((await send({ path: own(CLAUDE) })).status).toBe(200);

    holding = false;
    for (const release of releases) release();
    expect((await Promise.all(waiting)).map(({ status }) => status)).toEqual(
      Array(MAX_CHALLENGES_IN_FLIGHT).fill(200),
    );
    expect((await challenge()).status).toBe(200);
  });
});

describe("a request's body, which the listener reads before it answers", () => {
  /** Whether `promise` has settled once the events already waiting have run. */
  async function settled(promise: Promise<unknown>): Promise<boolean> {
    let done = false;
    void promise.then(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    return done;
  }

  it("is read to its end past its cap before it says 413, so the connection isn't reset (#2701)", async () => {
    const body = new PassThrough();
    const read = bodyOf(body, 4);

    body.write("12345");
    expect(await settled(read)).toBe(false);
    body.write("67890");
    expect(await settled(read)).toBe(false);

    body.end();
    expect(await read).toBe(413);
  });

  it("gives a body at or under its cap as its JSON, and one that isn't JSON as 400", async () => {
    const body = new PassThrough();
    const read = bodyOf(body, 8);
    body.end('{"a":1}');
    expect(await read).toEqual({ json: { a: 1 } });

    const broken = new PassThrough();
    const notJson = bodyOf(broken, 8);
    broken.end("{");
    expect(await notJson).toBe(400);
  });
});
