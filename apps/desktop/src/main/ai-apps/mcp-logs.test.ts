import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { PROOF_PATH } from "@webforge/mcp-bridge";
import { STYLE_BRIEF_MAX } from "@webforge/model";
import { usablePort } from "@webforge/publish/ports";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiResponse } from "../../shared/ipc/ai.js";
import { setLogSink } from "../log.js";
import { MCP_HOST, MCP_PATH } from "./mcp-address.js";
import { createAppLimits } from "./mcp-limits.js";
import { type McpListener, startMcpListener } from "./mcp-listener.js";
import { createMcpServer, type McpApp } from "./mcp-server.js";

/** What an AI app sends and gets back here: it must reach no log, console or crash report. */
const MARKER = "zzMarker49zz";
const CLAUDE: McpApp = { id: "6f1c1b8e-6a43-4f53-9a0b-4a4f8f3c2d11", name: "Claude" };
/** Claude's own address's path, which names it (AIA-19). */
const CLAUDE_PATH = `${MCP_PATH}/${CLAUDE.id}`;

/** Everything written: the log sink's lines, the console's, and errors nobody caught. */
let written: string[] = [];
const keep = (...parts: unknown[]) => {
  written.push(parts.map((part) => (part instanceof Error ? part.stack : String(part))).join(" "));
};
let listener: McpListener;

beforeEach(() => {
  written = [];
  setLogSink((level, line) => keep(level, line));
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation(keep);
  }
  process.on("unhandledRejection", keep);
  process.on("uncaughtException", keep);
});

afterEach(async () => {
  await listener.close();
  setLogSink();
  vi.restoreAllMocks();
  process.off("unhandledRejection", keep);
  process.off("uncaughtException", keep);
});

/** The answers `ask` gives in turn, the last one a throw. */
const answers: (() => AiResponse)[] = [
  () => ({ status: "done", data: { text: MARKER } }),
  () => ({ status: "invalid", message: `Not a ${MARKER}` }),
  () => ({ status: "declined", message: MARKER }),
  () => {
    throw new Error(`The window failed on ${MARKER}`);
  },
];

/** A raw request to the listener at `path`, for what an SDK client never sends. */
function raw(path: string, body: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: MCP_HOST,
        port: listener.port,
        path,
        method: "POST",
        headers: {
          host: `${MCP_HOST}:${listener.port}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

describe("what AI apps send and get, kept out of the logs (4.9, security review)", () => {
  it("logs nothing of a tool call, its answer, its failure or a refused request", async () => {
    let turn = 0;
    const limits = createAppLimits(async () => {
      const answer = answers[Math.min(turn, answers.length - 1)];
      turn += 1;
      return answer?.() ?? { status: "busy", message: "" };
    });
    listener = await startMcpListener({
      // A port the MCP client's fetch reaches: never one it refuses (#1492).
      port: await usablePort(),
      appOf: async (id) => (id === CLAUDE.id ? CLAUDE : undefined),
      unlisted: { id: "unlisted", name: "Unlisted AI app" },
      proofOf: async () => null,
      connected: () => undefined,
      notPaired: "Not paired",
      serverFor: (app) =>
        createMcpServer({ name: "Webforge", version: "1" }, app, (asked) =>
          limits.ask(app.id, asked),
        ),
    });
    const client = new Client({ name: "test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(
        new URL(`http://${MCP_HOST}:${listener.port}${CLAUDE_PATH}`),
      ),
    );

    const results = [];
    for (const name of ["outline", "editText", "addPage", "fields"]) {
      results.push(
        await client
          .callTool({ name, arguments: { title: MARKER, text: MARKER, nodeId: MARKER } })
          .catch((error: unknown) => error),
      );
    }
    // A brief with its style brief (#2773), and one too long.
    for (const styleBrief of [`Calm ${MARKER}`, MARKER.repeat(STYLE_BRIEF_MAX)]) {
      await client
        .callTool({
          name: "createSiteFromBrief",
          arguments: { businessType: "trades", name: MARKER, styleBrief },
        })
        .catch(() => undefined);
    }
    await client.callTool({ name: MARKER, arguments: {} }).catch(() => undefined);
    await client.close();
    // What no client sends: an app it doesn't have, a challenge for one, a body over the cap, one
    // that isn't JSON.
    expect(await raw(`${MCP_PATH}/${randomUUID()}`, `{"x":"${MARKER}"}`)).toBe(404);
    expect(await raw(PROOF_PATH, JSON.stringify({ app: MARKER, nonce: "n".repeat(43) }))).toBe(404);
    expect(await raw(CLAUDE_PATH, `${MARKER}`.repeat(200_000))).toBe(413);
    expect(await raw(CLAUDE_PATH, `{${MARKER}`)).toBe(400);
    await new Promise((resolve) => setTimeout(resolve, 50));

    // The app got its answers: the marker went through, as it should.
    expect(JSON.stringify(results)).toContain(MARKER);
    expect(written.filter((line) => line.includes(MARKER))).toEqual([]);
  });
});
