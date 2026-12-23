import { join } from "node:path";
import { PassThrough } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { usablePort } from "@webforge/publish/ports";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { runBridge } from "./bridge.js";
import { buildBridge } from "./build.js";
import { BRIDGE_ENV, type BridgeConfig, configFromEnv } from "./config.js";
import {
  APP,
  MESSAGES,
  PROOF,
  type ProofMode,
  startTestServer,
  TEST_INSTRUCTIONS,
} from "./test-server.test-helper.js";

/** Declared before the cleanups below, so a test's folder goes once they have run. */
const tempDir = tempDirFactory("webforge-bridge-");
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const configFor = (address: string): BridgeConfig => ({
  address,
  app: APP,
  proof: PROOF,
  messages: MESSAGES,
});

async function serve(mode?: ProofMode) {
  const server = await startTestServer(mode);
  cleanups.push(server.close);
  return server;
}

/** The bridge in this process, with a stdin to write JSON-RPC lines to and its answers. */
function bridge(config: BridgeConfig) {
  const input = new PassThrough();
  const output = new PassThrough();
  const answers: unknown[] = [];
  let buffered = "";
  output.on("data", (chunk: Buffer) => {
    buffered += chunk.toString("utf8");
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) answers.push(JSON.parse(line));
  });
  const running = runBridge({ input, output, config });
  cleanups.push(() => {
    input.end();
    return running;
  });
  return {
    send: (...messages: unknown[]) => {
      for (const message of messages) input.write(`${JSON.stringify(message)}\n`);
    },
    /** Writes a line as it is. */
    raw: (line: string) => input.write(`${line}\n`),
    answers,
    /** Ends stdin, and waits for every message to be answered. */
    done: async () => {
      input.end();
      await running;
      return answers;
    },
  };
}

const initialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1.0.0" },
  },
};
const initialized = { jsonrpc: "2.0", method: "notifications/initialized" };
const listTools = (id: number) => ({ jsonrpc: "2.0", id, method: "tools/list" });

describe("the bridge (ADR 0021)", () => {
  it(
    "relays a stdio client's MCP to Webforge, with no key, once bundled (AIA-19)",
    async () => {
      const server = await serve();
      const dir = tempDir();
      const file = join(dir, "index.mjs");
      await buildBridge(file);

      const client = new Client({ name: "Claude", version: "1.0.0" });
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [file],
        env: {
          [BRIDGE_ENV.address]: server.address,
          [BRIDGE_ENV.app]: APP,
          [BRIDGE_ENV.proof]: PROOF,
          [BRIDGE_ENV.messages]: JSON.stringify(MESSAGES),
        },
        stderr: "pipe",
      });
      let stderr = "";
      transport.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      await client.connect(transport);
      cleanups.push(() => client.close());

      // The server's instructions reach the app as they are: the design guidance (DG-1, 5.49).
      expect(client.getInstructions()).toBe(TEST_INSTRUCTIONS);
      expect((await client.listTools()).tools.map(({ name }) => name)).toEqual(["echo"]);
      const called = await client.callTool({ name: "echo", arguments: { text: "Hello" } });
      expect(called.content).toEqual([{ type: "text", text: '{"text":"Hello"}' }]);
      // Every message went after a challenge, and nothing went with a key.
      const sent = server.seen.filter(({ path }) => path === "/mcp");
      expect(sent.length).toBeGreaterThanOrEqual(3);
      const challenges = server.seen.filter(({ path }) => path === "/mcp/proof");
      expect(challenges).toHaveLength(sent.length);
      expect(server.seen.every(({ authorization }) => authorization === undefined)).toBe(true);
      // It logs nothing.
      expect(stderr).toBe("");
      // Bundling the bridge and starting Node take a few seconds when the run is busy.
    },
    scaledTestTimeout(30_000),
  );

  it("sends no Authorization header, on a challenge or a message (AIA-19)", async () => {
    const server = await serve();
    const relay = bridge(configFor(server.address));
    relay.send(initialize, initialized, listTools(2));

    expect((await relay.done()).map((answer) => (answer as { id?: number }).id)).toEqual([1, 2]);
    expect(server.seen.map(({ path }) => path)).toContain("/mcp");
    expect(server.seen.every(({ authorization }) => authorization === undefined)).toBe(true);
  });

  it("tells the app to add it again when Webforge says it isn't paired, and sends it nothing (#2651)", async () => {
    const server = await serve("not-paired");
    const relay = bridge(configFor(server.address));
    relay.send(initialize, listTools(2));

    expect(await relay.done()).toEqual([
      { jsonrpc: "2.0", id: 1, error: { code: -32000, message: MESSAGES.notPaired } },
      { jsonrpc: "2.0", id: 2, error: { code: -32000, message: MESSAGES.notPaired } },
    ]);
    expect(server.seen.map(({ path }) => path)).toEqual(["/mcp/proof", "/mcp/proof"]);
  });

  it.each([
    ["doesn't know the proof", "wrong"],
    ["passes the challenge on to Webforge at another port", "other-port"],
  ] as const)("sends no message to a server that %s", async (_, mode) => {
    const server = await serve(mode);
    const relay = bridge(configFor(server.address));
    relay.send(initialize, listTools(2));

    expect(await relay.done()).toEqual([
      { jsonrpc: "2.0", id: 1, error: { code: -32000, message: MESSAGES.notWebforge } },
      { jsonrpc: "2.0", id: 2, error: { code: -32000, message: MESSAGES.notWebforge } },
    ]);
    expect(server.seen.map(({ path }) => path)).toEqual(["/mcp/proof", "/mcp/proof"]);
  });

  it("never sends a message on a connection other than the one it checked", async () => {
    const server = await serve("close");
    const relay = bridge(configFor(server.address));
    relay.send(initialize);

    expect(await relay.done()).toEqual([
      { jsonrpc: "2.0", id: 1, error: { code: -32000, message: MESSAGES.unreachable } },
    ]);
    expect(server.seen.map(({ path }) => path)).toEqual(["/mcp/proof"]);
  });

  it("tells the app when nothing answers: Webforge is closed, or AI apps is off", async () => {
    const relay = bridge(configFor(`http://127.0.0.1:${await usablePort()}/mcp`));
    relay.send(initialize, initialized);

    expect(await relay.done()).toEqual([
      { jsonrpc: "2.0", id: 1, error: { code: -32000, message: MESSAGES.unreachable } },
    ]);
  });

  it("starts a new session, unseen by the app, when Webforge has ended its own", async () => {
    const server = await serve();
    const relay = bridge(configFor(server.address));
    relay.send(initialize, initialized);
    await expect.poll(() => relay.answers.length).toBe(1);

    server.endSessions();
    relay.send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "echo", arguments: { n: 1 } },
    });
    relay.send(listTools(3));

    const answers = await relay.done();
    // The app's own initialize is answered once, and its call reaches the new session once.
    expect(answers.filter((each) => (each as { id?: number }).id === 1)).toHaveLength(1);
    expect(answers).toContainEqual({
      jsonrpc: "2.0",
      id: 2,
      result: { content: [{ type: "text", text: '{"n":1}' }] },
    });
    expect(answers).toContainEqual(expect.objectContaining({ id: 3, result: expect.anything() }));
    expect(server.calls()).toBe(1);
  });

  it("answers a line that isn't JSON with a parse error, and carries on", async () => {
    const server = await serve();
    const relay = bridge(configFor(server.address));
    relay.send(initialize);
    await expect.poll(() => relay.answers.length).toBe(1);
    relay.raw("{not json");

    const answers = await relay.done();
    expect(answers[1]).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
  });
});

describe("the bridge's settings", () => {
  const env = {
    [BRIDGE_ENV.address]: "http://127.0.0.1:51234/mcp",
    [BRIDGE_ENV.app]: APP,
    [BRIDGE_ENV.proof]: PROOF,
    [BRIDGE_ENV.messages]: JSON.stringify(MESSAGES),
  };

  it("reads them from the environment, with no key (AIA-19)", () => {
    expect(configFromEnv(env)).toEqual(configFor("http://127.0.0.1:51234/mcp"));
  });

  it("leaves unread the key an extension written before AIA-19 still sets", () => {
    // Claude Desktop filled the old extension's one setting in as WEBFORGE_KEY.
    const old = { ...env, WEBFORGE_KEY: "k".repeat(43) };
    expect(configFromEnv(old)).toEqual(configFor("http://127.0.0.1:51234/mcp"));
    expect(configFromEnv({ ...env, WEBFORGE_KEY: "not a key" })).toEqual(
      configFor("http://127.0.0.1:51234/mcp"),
    );
  });

  it.each([
    ["an address that isn't loopback's", { [BRIDGE_ENV.address]: "http://example.com:1/mcp" }],
    ["localhost, not the literal address", { [BRIDGE_ENV.address]: "http://localhost:1/mcp" }],
    ["no app", { [BRIDGE_ENV.app]: undefined }],
    ["a short proof", { [BRIDGE_ENV.proof]: "short" }],
    ["messages that aren't JSON", { [BRIDGE_ENV.messages]: "{" }],
    ["a message missing", { [BRIDGE_ENV.messages]: JSON.stringify({ failed: "x" }) }],
    [
      "the old messages, with no notPaired",
      {
        [BRIDGE_ENV.messages]: JSON.stringify({
          unreachable: "u",
          notWebforge: "n",
          keyRefused: "k",
          failed: "f",
        }),
      },
    ],
  ])("refuses %s", (_, change) => {
    expect(configFromEnv({ ...env, ...change })).toBeUndefined();
  });
});
