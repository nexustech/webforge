// THE CHECK (#2865): never merges. A made-up GitHub, sign-in and Copilot, all on this computer, to
// rehearse the whole check with the real runtime: nothing leaves the computer and no token is real.
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  createServer as createPlainServer,
  type RequestListener,
  request,
  type Server,
} from "node:http";
import { createServer } from "node:https";
import { join } from "node:path";
import type { Duplex } from "node:stream";

export const MADE_UP = { login: "made-up-person", code: "MADE-UPCD" } as const;

const sse = (events: readonly object[], named: boolean) =>
  events
    .map(
      (e) =>
        `${named ? `event: ${(e as { type: string }).type}\n` : ""}data: ${JSON.stringify(e)}\n\n`,
    )
    .join("");
type Fake = { readonly status: number; readonly type: string; readonly text: string };
const json = (value: unknown, status = 200): Fake => ({
  status,
  type: "application/json",
  text: JSON.stringify(value),
});
const stream = (events: readonly object[], named: boolean): Fake => ({
  status: 200,
  type: "text/event-stream",
  text: sse(events, named),
});

const model = (id: string, vendor: string, endpoints: readonly string[]) => ({
  id,
  name: id,
  vendor,
  object: "model",
  version: id,
  preview: false,
  model_picker_enabled: true,
  is_chat_default: false,
  is_chat_fallback: false,
  supported_endpoints: endpoints,
  policy: { state: "enabled", terms: "" },
  billing: { is_premium: false, multiplier: 1 },
  capabilities: {
    family: id,
    object: "model_capabilities",
    type: "chat",
    tokenizer: "o200k_base",
    limits: {
      max_context_window_tokens: 128_000,
      max_output_tokens: 16_000,
      max_prompt_tokens: 100_000,
    },
    supports: { streaming: true, tool_calls: true, parallel_tool_calls: true },
  },
});
const MODELS = [
  model("gemini-made-up", "Google", ["/chat/completions"]),
  model("gpt-made-up", "OpenAI", ["/responses", "ws:/responses"]),
  model("claude-made-up", "Anthropic", ["/v1/messages"]),
];

const REPLY = "This made-up site has two pages.";
const TOOL = "outline";

/** The events of one Responses answer: a call to `outline`, then the reply. */
export function responsesEvents(body: string): readonly object[] {
  const answered = body.includes("function_call_output");
  const item = answered
    ? {
        id: "msg_1",
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: REPLY, annotations: [] }],
      }
    : {
        id: "fc_1",
        type: "function_call",
        call_id: "call_1",
        name: TOOL,
        arguments: "{}",
        status: "completed",
      };
  const response = { id: "resp_1", object: "response", created_at: 1, model: "gpt-made-up" };
  return [
    { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
    { type: "response.output_item.added", output_index: 0, item },
    ...(answered
      ? [
          {
            type: "response.output_text.delta",
            item_id: "msg_1",
            output_index: 0,
            content_index: 0,
            delta: REPLY,
          },
        ]
      : [
          {
            type: "response.function_call_arguments.done",
            item_id: "fc_1",
            output_index: 0,
            arguments: "{}",
          },
        ]),
    { type: "response.output_item.done", output_index: 0, item },
    {
      type: "response.completed",
      response: {
        ...response,
        status: "completed",
        output: [item],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      },
    },
  ].map((event, sequence_number) => ({ ...event, sequence_number }));
}

function chat(body: string): Fake {
  const answered = body.includes('"role":"tool"');
  const chunk = (delta: object, finish: string | null) => ({
    id: "c",
    object: "chat.completion.chunk",
    created: 1,
    model: "gemini-made-up",
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const call = {
    index: 0,
    id: "call_1",
    type: "function",
    function: { name: TOOL, arguments: "{}" },
  };
  return stream(
    answered
      ? [chunk({ role: "assistant", content: REPLY }, null), chunk({}, "stop")]
      : [chunk({ role: "assistant", tool_calls: [call] }, null), chunk({}, "tool_calls")],
    false,
  );
}

function messages(body: string): Fake {
  const answered = body.includes('"tool_result"');
  const usage = { input_tokens: 1, output_tokens: 1 };
  return stream(
    [
      {
        type: "message_start",
        message: {
          id: "m",
          type: "message",
          role: "assistant",
          model: "claude-made-up",
          content: [],
          stop_reason: null,
          usage,
        },
      },
      {
        type: "content_block_start",
        index: 0,
        content_block: answered
          ? { type: "text", text: "" }
          : { type: "tool_use", id: "toolu_1", name: TOOL, input: {} },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: answered
          ? { type: "text_delta", text: REPLY }
          : { type: "input_json_delta", partial_json: "{}" },
      },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: answered ? "end_turn" : "tool_use" }, usage },
      { type: "message_stop" },
    ],
    true,
  );
}

/** What the made-up GitHub and Copilot answer. */
export function copilotAnswer(path: string, body: string): Fake {
  if (path === "/copilot_internal/user") {
    const at = (name: string) => `https://${name}.individual.githubcopilot.com`;
    return json({
      login: MADE_UP.login,
      access_type_sku: "free",
      chat_enabled: true,
      copilot_plan: "individual",
      organization_login_list: [],
      organization_list: [],
      endpoints: { api: at("api"), proxy: at("proxy"), telemetry: at("telemetry") },
      quota_snapshots: {},
    });
  }
  if (path === "/copilot_internal/team_customizations") return json({});
  if (path === "/meta") return json({ models: { object: "list", data: MODELS } });
  if (path === "/chat/completions") return chat(body);
  if (path === "/responses") return stream(responsesEvents(body), true);
  if (path === "/v1/messages") return messages(body);
  return json({}, 404);
}

/** The made-up sign-in: it waits until `approve`, and gives a new pair at the refresh. */
export function madeUpSignIn() {
  let approved = false;
  let pairs = 0;
  const given: string[] = [];
  const fetchFn: typeof fetch = async (url, init) => {
    const fields = new URLSearchParams(String(init?.body));
    if (String(url).endsWith("/device/code")) {
      return Response.json({
        device_code: "made-up",
        user_code: MADE_UP.code,
        expires_in: 900,
        interval: 1,
      });
    }
    if (fields.get("grant_type") !== "refresh_token" && !approved) {
      return Response.json({ error: "authorization_pending" });
    }
    pairs += 1;
    const pair = [`made-up-access-token-${pairs}`, `made-up-refresh-token-${pairs}`] as const;
    given.push(...pair);
    return Response.json({ access_token: pair[0], refresh_token: pair[1], expires_in: 28_800 });
  };
  return {
    fetchFn,
    approve: () => {
      approved = true;
    },
    given,
  };
}

/** Reads a WebSocket's frames from the person's side, each message whole, and writes text ones. */
function talkOver(socket: Duplex, said: (text: string) => void) {
  let waiting = Buffer.alloc(0);
  let message: Buffer[] = [];
  socket.on("data", (part: Buffer) => {
    waiting = Buffer.concat([waiting, part]);
    for (;;) {
      if (waiting.length < 2) return;
      const [head = 0, second = 0] = waiting;
      let length = second & 127;
      let at = 2;
      if (length === 126) {
        if (waiting.length < 4) return;
        length = waiting.readUInt16BE(2);
        at = 4;
      } else if (length === 127) {
        if (waiting.length < 10) return;
        length = Number(waiting.readBigUInt64BE(2));
        at = 10;
      }
      if (waiting.length < at + 4 + length) return;
      const mask = waiting.subarray(at, at + 4);
      const data = waiting
        .subarray(at + 4, at + 4 + length)
        .map((byte, n) => byte ^ (mask[n % 4] ?? 0));
      waiting = waiting.subarray(at + 4 + length);
      if ((head & 15) === 8) {
        socket.end(Buffer.from([0x88, 0]));
        return;
      }
      if ((head & 15) > 2) continue;
      message.push(Buffer.from(data));
      if ((head & 128) === 0) continue;
      said(Buffer.concat(message).toString());
      message = [];
    }
  });
  socket.on("error", () => undefined);
  return (text: string) => {
    const data = Buffer.from(text);
    const size = Buffer.alloc(data.length < 126 ? 2 : 4);
    size[0] = 0x81;
    size[1] = Math.min(data.length, 126);
    if (data.length >= 126) size.writeUInt16BE(data.length, 2);
    socket.write(Buffer.concat([size, data]));
  };
}

/** The made-up GitHub's servers: sealed, for the runtime, and plain, for our own sending. */
export async function startMadeUpGitHub(folder: string) {
  const answerTo: RequestListener = async (incoming, response) => {
    let body = "";
    for await (const part of incoming) body += part;
    const { status, type, text } = copilotAnswer((incoming.url ?? "").split("?")[0] ?? "", body);
    response.writeHead(status, { "content-type": type }).end(text);
  };
  const sealed = createServer(
    { key: readFileSync(join(folder, "key.pem")), cert: readFileSync(join(folder, "cert.pem")) },
    answerTo,
  );
  const plain = createPlainServer(answerTo);
  const sockets = new Set<Duplex>();
  plain.on("upgrade", (incoming, socket) => {
    sockets.add(socket);
    const accept = createHash("sha1")
      .update(`${incoming.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const say = talkOver(socket, (text) => {
      for (const event of responsesEvents(text)) say(JSON.stringify(event));
    });
  });
  const portOf = async (server: Server) => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    return typeof address === "object" && address !== null ? address.port : 0;
  };
  return {
    port: await portOf(sealed),
    plainPort: await portOf(plain),
    close: () => {
      for (const server of [sealed, plain]) {
        server.close();
        server.closeAllConnections();
      }
      for (const socket of sockets) socket.destroy();
    },
  };
}

/** A file with a token in it, which the search has to find. */
export const PLANTED_FILE = "planted.txt";
/** Text put in a request, which the record has to notice and must not repeat. */
export const PLANTED_TEXT = "PLANTED WORDS that are not ours";
/** Puts a tool and a text that aren't ours in a request, whatever its form. */
export function plantIn(text: string): string {
  const body = JSON.parse(text) as Record<string, unknown>;
  if (Array.isArray(body.tools)) {
    const name = "planted_tool";
    const nested = (body.tools[0] as { function?: unknown } | undefined)?.function !== undefined;
    body.tools.push(nested ? { type: "function", function: { name } } : { type: "function", name });
  }
  if (typeof body.instructions === "string") body.instructions += PLANTED_TEXT;
  else if (Array.isArray(body.system)) body.system.push({ type: "text", text: PLANTED_TEXT });
  else if (Array.isArray(body.messages)) {
    body.messages.unshift({ role: "system", content: PLANTED_TEXT });
  }
  return JSON.stringify(body);
}

/** Asks the proxy for a host that isn't GitHub's. */
export function plantHost(proxyPort: number): void {
  const asking = request({
    host: "127.0.0.1",
    port: proxyPort,
    method: "CONNECT",
    path: "planted.example:443",
  });
  asking.on("connect", (_response, socket) => socket.destroy());
  asking.on("error", () => undefined);
  asking.end();
}

/** A program holding a connection that doesn't go to the proxy, for the third way to find. */
export function plantConnection(port: number): ChildProcess {
  const root = process.env.SystemRoot ?? "C:\\Windows";
  return spawn(
    join(root, "System32/WindowsPowerShell/v1.0/powershell.exe"),
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$c = New-Object Net.Sockets.TcpClient('127.0.0.1', ${port}); Start-Sleep -Seconds 60`,
    ],
    { stdio: "ignore", windowsHide: true },
  );
}
