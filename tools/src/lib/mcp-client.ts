// A small MCP client for trial 5.63 (#2177): it runs Webforge's own bridge, from a paired app's
// Claude extension (`.mcpb`, ADR 0021), as Claude Desktop does, and speaks JSON-RPC to it a line
// at a time. It logs nothing it sends or receives. Imported as `@webforge/tools/lib/mcp-client`.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { BRIDGE_ENV } from "@webforge/mcp-bridge";
import { unzipSync } from "fflate";
import { z } from "zod";

const manifestSchema = z.object({
  server: z.object({
    entry_point: z.string().min(1),
    mcp_config: z.object({ env: z.record(z.string(), z.string()) }),
  }),
});

/** A paired app's bridge, unpacked from its extension: run it with {@link connect}. */
export type Bridge = {
  readonly entry: string;
  /**
   * The bridge's settings from the manifest: only its own (`WEBFORGE_*`), the key's placeholder left
   * out. The pairing's proof is among them, held in memory and passed to the bridge only.
   */
  readonly env: Readonly<Record<string, string>>;
  /** Deletes the unpacked folder, which holds the bridge's script. */
  readonly remove: () => Promise<void>;
};

/** Unpacks `archive`, a Claude extension Webforge wrote, into a folder only this account reads. */
export async function unpackExtension(archive: Uint8Array): Promise<Bridge> {
  const files = unzipSync(archive);
  const manifestBytes = files["manifest.json"];
  if (manifestBytes === undefined) throw new Error("This isn't a Webforge extension: no manifest.");
  const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
  const entryBytes = files[manifest.server.entry_point];
  if (entryBytes === undefined) throw new Error("This isn't a Webforge extension: no bridge.");
  const folder = await mkdtemp(join(tmpdir(), "webforge-ai-briefs-"));
  const entry = join(folder, "bridge.mjs");
  await writeFile(entry, entryBytes, { mode: 0o600 });
  const env = Object.fromEntries(
    Object.entries(manifest.server.mcp_config.env).filter(
      ([name, value]) => name.startsWith("WEBFORGE_") && !value.includes("${user_config"),
    ),
  );
  return { entry, env, remove: () => rm(folder, { recursive: true, force: true }) };
}

const responseSchema = z.object({
  id: z.number(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
});

/** A tool the server offers, as `tools/list` answers. */
export type McpTool = {
  readonly name: string;
  readonly description?: string | undefined;
  readonly inputSchema: Record<string, unknown>;
};

const toolsSchema = z.object({
  tools: z.array(
    z.object({
      name: z.string(),
      description: z.string().optional(),
      inputSchema: z.record(z.string(), z.unknown()),
    }),
  ),
});

const initializeSchema = z.object({ instructions: z.string().optional() });

/** What a tool call answered: its text parts joined, and whether it was an error. */
export type ToolAnswer = { readonly text: string; readonly isError: boolean };

const callSchema = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
  isError: z.boolean().optional(),
});

/** A JSON-RPC connection over a child's stdin and stdout, one message a line. */
export class McpClient {
  readonly #child: ChildProcess;
  readonly #pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  #next = 1;
  /** Set once the bridge has stopped or failed: a request after that is refused at once. */
  #stopped = false;

  constructor(child: ChildProcess) {
    this.#child = child;
    // A bridge that can't start, or a pipe that breaks, fails what's waiting rather than throwing.
    const failAll = () => {
      this.#stopped = true;
      for (const waiting of this.#pending.values())
        waiting.reject(new Error("The bridge stopped."));
      this.#pending.clear();
    };
    child.on("error", failAll);
    child.stdin?.on("error", failAll);
    if (child.stdout === null) throw new Error("The bridge has no stdout.");
    createInterface({ input: child.stdout }).on("line", (line) => {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      const parsed = responseSchema.safeParse(message);
      if (!parsed.success) return;
      const waiting = this.#pending.get(parsed.data.id);
      if (waiting === undefined) return;
      this.#pending.delete(parsed.data.id);
      if (parsed.data.error) waiting.reject(new Error(parsed.data.error.message));
      else waiting.resolve(parsed.data.result);
    });
    child.on("exit", failAll);
  }

  #send(message: object) {
    this.#child.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  }

  request(method: string, params: object = {}): Promise<unknown> {
    if (this.#stopped) return Promise.reject(new Error("The bridge stopped."));
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#send({ id, method, params });
    });
  }

  /** Starts the session; resolves to the server's instructions for the model, if it gives any. */
  async initialize(): Promise<string | undefined> {
    const result = initializeSchema.parse(
      await this.request("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "webforge-ai-briefs", version: "0.0.0" },
      }),
    );
    this.#send({ method: "notifications/initialized" });
    return result.instructions;
  }

  async tools(): Promise<readonly McpTool[]> {
    return toolsSchema.parse(await this.request("tools/list")).tools;
  }

  async call(name: string, args: unknown): Promise<ToolAnswer> {
    const result = callSchema.parse(await this.request("tools/call", { name, arguments: args }));
    const text = (result.content ?? []).map((part) => part.text ?? "").join("\n");
    return { text, isError: result.isError === true };
  }

  close(): void {
    this.#child.stdin?.end();
    this.#child.kill();
  }
}

/** Runs `bridge` with the app's `key` and connects to it. The key is passed in memory only. */
export function connect(bridge: Bridge, key: string): McpClient {
  const child = spawn(process.execPath, [bridge.entry], {
    env: { ...process.env, ...bridge.env, [BRIDGE_ENV.key]: key },
    stdio: ["pipe", "pipe", "ignore"],
  });
  return new McpClient(child);
}
