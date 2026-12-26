// THE CHECK (#2865): never merges. Signs in, refreshes once, lists the models, sends a few short
// made-up messages, and writes down names, counts and yes or no. Both tokens stay in memory.
import type { ChildProcess } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { join } from "node:path";
import {
  type CopilotClient,
  type CopilotRequestContext,
  CopilotRequestHandler,
  CopilotWebSocketForwarder,
  type CopilotWebSocketHandler,
} from "@microsoft/copilot-sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAssistantMcpServer } from "../ai-apps/mcp-server.js";
import { askForCode, refreshPair } from "../assistant/github-sign-in.js";
import { openingOf, startReply } from "../assistant/reply-rules.js";
import { type Connections, createHosts, createWatcher, startProxy } from "./hosts.js";
import {
  PLANTED_FILE,
  plantConnection,
  plantHost,
  plantIn,
  startMadeUpGitHub,
} from "./rehearsal.js";
import {
  compact,
  nameOf,
  type Ours,
  oursAlone,
  type Reading,
  readRequest,
} from "./request-reader.js";
import { createRuntime, memoryFiles } from "./runtime.js";

const MESSAGE =
  "This is a made-up message. Use outline to list this site's pages, then say how many there are. Change nothing.";
const TOOL_ANSWER = JSON.stringify({
  status: "done",
  data: {
    pages: [
      { id: "home", title: "Made-up home" },
      { id: "about", title: "Made-up about" },
    ],
  },
});
const SESSION_MS = 90_000;

export type Rehearsal = {
  /** Holds `key.pem` and `cert.pem`, made for the rehearsal. */
  readonly folder: string;
  readonly plant: boolean;
};
export type CheckOptions = {
  readonly clientId: string;
  readonly fetchFn: typeof fetch;
  readonly runtimePath: string;
  /** The program's own data folder. */
  readonly data: string;
  readonly signal: AbortSignal;
  readonly rehearsal: Rehearsal | undefined;
  readonly showCode: (code: string) => void;
  readonly step: (text: string) => void;
};

type RequestRecord = {
  readonly model: string;
  readonly host: string;
  readonly path: string;
  readonly method: string;
  readonly transport: string;
  readonly headers: readonly string[];
  readonly firstInSession: boolean;
  readonly oursAlone: "yes" | "no" | "not read" | "nothing to read";
  /** Whether the user name, the computer's name or the program's folder is in it. */
  readonly localNames: boolean;
  /** Its answer's status, or a WebSocket's last kind of message. */
  answer: string;
  readonly reading?: Reading;
};

/** What's saved: names, counts, and yes or no. */
export type CheckRecord = {
  readonly check: "github-copilot-signed-in";
  readonly rehearsal: boolean;
  readonly versions: Readonly<Record<string, string>>;
  readonly answers: Readonly<Record<string, string>>;
  readonly hosts: readonly { readonly host: string; readonly seenBy: readonly string[] }[];
  readonly connections: Connections;
  readonly modelsListed: number;
  readonly sessions: readonly Readonly<Record<string, string | number | boolean>>[];
  readonly requests: readonly RequestRecord[];
  readonly tokensOnDisk: string;
  readonly problems: readonly string[];
};
export type CheckOutcome =
  | { readonly status: "recorded"; readonly record: CheckRecord }
  | { readonly status: "stopped" }
  /** The sign-in ended without a pair, by its present results. */
  | { readonly status: "not-signed-in"; readonly why: string }
  | { readonly status: "unsafe-record" };

/** A path's plain words: anything else, an id say, is left out. */
const pathOf = (url: URL) =>
  url.pathname
    .split("/")
    .map((part) => (/^(v\d+|[a-z_]{0,40})$/.test(part) ? part : "…"))
    .join("/");

/** An error's own code, from its class and status: never its message, which may quote anything. */
const problem = (where: string, error: unknown) => {
  const { name, code, status } = error as { name?: unknown; code?: unknown; status?: unknown };
  const message = error instanceof Error ? error.message : "";
  const [, http] =
    /(?:"status"\s*:\s*|\b(?:status|failed|error|info): ?)([1-5]\d\d)\b/i.exec(message) ?? [];
  const [, kind] = /"kind"\s*:\s*"([a-z_-]{1,30})"/.exec(message) ?? [];
  const parts = [name, code, status, http, kind].filter((part) =>
    /^[\w-]{1,40}$/.test(String(part ?? " ")),
  );
  return [where, ...parts].join(" ");
};

/** Every string in `value`, for finding what the model wrote when it comes back. */
function leaves(value: unknown, into: Set<string>): void {
  if (typeof value === "string") into.add(value);
  else if (typeof value === "object" && value !== null) {
    for (const each of Object.values(value)) leaves(each, into);
  }
}

/** Whether any of `words` is in a file under `folder`; a file that can't be read is counted. */
function searchFolder(folder: string, words: readonly string[]) {
  let found = 0;
  let unread = 0;
  let files = 0;
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    files += 1;
    try {
      const bytes = readFileSync(join(entry.parentPath, entry.name));
      const has = words.some(
        (word) => bytes.includes(word) || bytes.includes(Buffer.from(word, "utf16le")),
      );
      if (has) found += 1;
    } catch {
      unread += 1;
    }
  }
  return { found, unread, files };
}

/** The real system text and tools, each tool answering with made-up text. */
async function ourSide() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createAssistantMcpServer({ name: "Webforge", version: "0" }, async () => ({
    status: "done",
    data: {},
  })).connect(serverSide);
  const client = new Client({ name: "check", version: "0" });
  await client.connect(clientSide);
  const request = {
    tools: client,
    earlier: [],
    message: MESSAGE,
    selection: {},
    signal: new AbortController().signal,
    stillOpen: () => true,
    addCost: async () => false,
    counted: async () => undefined,
    onText: () => undefined,
    onTool: () => undefined,
    ask: async () => ({ answer: "" }),
  };
  const started = await startReply(request);
  if (started.status !== "started") throw new Error("tools");
  return { opening: openingOf(request), tools: started.run.tools };
}

/** Up to three models, one of each maker whose requests differ, the least costly of each. */
function pick(
  models: readonly { id: string; policy?: { state?: string }; billing?: { multiplier?: number } }[],
) {
  const usable = models
    .filter(({ id, policy }) => !/embed/i.test(id) && (policy?.state ?? "enabled") === "enabled")
    .sort((a, b) => (a.billing?.multiplier ?? 1) - (b.billing?.multiplier ?? 1));
  const kinds = [/^claude/i, /^(gpt|o\d)/i, /^(?!claude|gpt|o\d)/i];
  return kinds.flatMap((kind) => usable.find(({ id }) => kind.test(id)) ?? []).map(({ id }) => id);
}

export async function runCheck(options: CheckOptions): Promise<CheckOutcome> {
  const watcher = createWatcher();
  try {
    return await check(options, watcher);
  } finally {
    watcher.close();
  }
}

async function check(
  options: CheckOptions,
  watcher: ReturnType<typeof createWatcher>,
): Promise<CheckOutcome> {
  const { signal, rehearsal, step } = options;
  const github = { fetchFn: options.fetchFn, clientId: options.clientId };
  const asked = await askForCode(github, signal);
  if (!("shown" in asked)) {
    return signal.aborted ? { status: "stopped" } : { status: "not-signed-in", why: asked.status };
  }
  options.showCode(asked.shown.code);
  const signedIn = await asked.answered();
  if (signal.aborted) return { status: "stopped" };
  if (signedIn.status !== "signed-in") return { status: "not-signed-in", why: signedIn.status };

  const answers: Record<string, string> = { "signed in with no scope": "yes" };
  const problems: string[] = [];
  let { pair } = signedIn;
  const secrets = [pair.accessToken, pair.refreshToken, asked.shown.code];

  step("Signed in. Asking GitHub for a new pair of tokens once.");
  const refreshed = await refreshPair(github, pair.refreshToken);
  if (refreshed.status === "refreshed") {
    const both =
      refreshed.pair.accessToken !== pair.accessToken &&
      refreshed.pair.refreshToken !== pair.refreshToken;
    answers["refresh works without a secret"] = "yes";
    answers["refresh gives two new tokens"] = both ? "yes" : "no";
    pair = refreshed.pair;
    secrets.push(pair.accessToken, pair.refreshToken);
  } else {
    answers["refresh works without a secret"] = `no: ${refreshed.status}`;
  }
  answers["a token lasts, in minutes"] = String(Math.round(pair.accessLasts / 60_000));

  // Closing the window cleans up at once: nothing may be written or started after it.
  if (signal.aborted) return { status: "stopped" };
  const run = join(options.data, "run");
  rmSync(run, { recursive: true, force: true });
  mkdirSync(run, { recursive: true });
  const { opening, tools } = await ourSide();
  const said = new Set<string>();
  const ours: Ours = {
    system: opening.system,
    message: opening.message,
    tools: new Map(
      tools.map(({ function: { name, description, parameters } }) => [
        name,
        { description, schema: parameters },
      ]),
    ),
    results: new Set([TOOL_ANSWER]),
    said,
  };
  const local = [userInfo().username, hostname(), run, run.replaceAll("\\", "\\\\")];

  const hosts = createHosts();
  const madeUp = rehearsal === undefined ? undefined : await startMadeUpGitHub(rehearsal.folder);
  const proxy = await startProxy(hosts, (host, port) =>
    madeUp === undefined ? { host, port } : { host: "127.0.0.1", port: madeUp.port },
  );
  const requests: RequestRecord[] = [];
  const begun = new Set<string>();
  let modelNow = "";

  /** Records one request. A session's first is the first that carries our message's place. */
  const note = (
    at: { url: string; method: string; transport: string; session: string | undefined },
    headers: readonly (readonly [string, string])[],
    body: string,
  ): RequestRecord => {
    const url = new URL(at.url);
    hosts.add(url.host, "model-request");
    let reading: Reading | undefined;
    try {
      reading = body === "" ? undefined : readRequest(JSON.parse(body), ours);
    } catch {
      reading = undefined;
    }
    const session = at.session ?? modelNow;
    const first = body !== "" && !begun.has(session);
    if (body !== "") begun.add(session);
    const all = `${body}\n${headers.map(([, value]) => value).join("\n")}`.toLowerCase();
    const noted: RequestRecord = {
      answer: "none",
      model: nameOf(modelNow),
      host: url.host,
      path: pathOf(url),
      method: at.method,
      transport: at.transport,
      headers: [...new Set(headers.map(([name]) => nameOf(name.toLowerCase())))].sort(),
      firstInSession: first,
      oursAlone:
        body === ""
          ? "nothing to read"
          : reading === undefined
            ? "not read"
            : oursAlone(reading, first)
              ? "yes"
              : "no",
      localNames: local.some((name) => name.length > 2 && all.includes(name.toLowerCase())),
      ...(reading === undefined ? {} : { reading }),
    };
    requests.push(noted);
    return noted;
  };
  const planted = (body: string) =>
    rehearsal?.plant === true && body !== "" ? plantIn(body) : body;

  /** Where a request really goes: a rehearsal's all go to the made-up GitHub, on this computer. */
  const sendTo = (url: string) => {
    if (madeUp === undefined) return url;
    const { protocol, pathname } = new URL(url);
    const scheme = protocol.startsWith("ws") ? "ws" : "http";
    return `${scheme}://127.0.0.1:${madeUp.plainPort}${pathname}`;
  };

  class Reader extends CopilotRequestHandler {
    protected override async sendRequest(
      request: Request,
      context: CopilotRequestContext,
    ): Promise<Response> {
      const body = planted(await request.clone().text());
      const { url, method } = request;
      const noted = note(
        { url, method, transport: "http", session: context.sessionId },
        [...request.headers],
        body,
      );
      const { headers } = request;
      const sent =
        madeUp === undefined
          ? request
          : new Request(sendTo(url), { method, headers, ...(body === "" ? {} : { body }) });
      try {
        const response = await super.sendRequest(sent, context);
        noted.answer = String(response.status);
        return response;
      } catch (error) {
        noted.answer = problem("failed", error);
        throw error;
      }
    }
    protected override async openWebSocket(
      context: CopilotRequestContext,
    ): Promise<CopilotWebSocketHandler> {
      const headers = Object.entries(context.headers).flatMap(([name, values]) =>
        (values ?? []).map((value) => [name, value] as const),
      );
      const { url, sessionId } = context;
      let last: RequestRecord | undefined;
      return new (class extends CopilotWebSocketForwarder {
        override sendRequestMessage(data: string | Uint8Array) {
          const text = planted(typeof data === "string" ? data : new TextDecoder().decode(data));
          last = note(
            { url, method: "MESSAGE", transport: "websocket", session: sessionId },
            headers,
            text,
          );
          super.sendRequestMessage(rehearsal === undefined ? data : text);
        }
        override sendResponseMessage(data: string | Uint8Array) {
          const [, type = ""] =
            /"type"\s*:\s*"([\w.]{1,60})"/.exec(String(data).slice(0, 200)) ?? [];
          // The last kind of message shows how it ended.
          if (last !== undefined) last.answer = type;
          return super.sendResponseMessage(data);
        }
      })({ ...context, url: sendTo(url) });
    }
  }

  let client: CopilotClient | undefined;
  let plant: ChildProcess | undefined;
  const stop = () => {
    void client?.forceStop().catch(() => undefined);
    watcher.close();
    plant?.kill();
    proxy.close();
    madeUp?.close();
  };
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) {
    stop();
    return { status: "stopped" };
  }
  const sessions: Record<string, string | number | boolean>[] = [];
  let listed = 0;
  try {
    client = createRuntime({
      path: options.runtimePath,
      run,
      proxyPort: proxy.port,
      hosts,
      handler: new Reader(),
      ...(rehearsal === undefined ? {} : { certificate: join(rehearsal.folder, "cert.pem") }),
    });
    step("Starting GitHub's Copilot program.");
    await client.start();
    if (rehearsal?.plant === true && madeUp !== undefined) {
      plant = plantConnection(madeUp.port);
      plantHost(proxy.port);
    }
    const { pid } = (client as unknown as { cliProcess?: { pid?: number } }).cliProcess ?? {};
    const pids = [pid, plant?.pid].filter((each) => each !== undefined);
    if (pids.length > 0) await watcher.watch(pids, proxy.port);
    else problems.push("runtime pid unknown");

    step("Listing the models.");
    const { models } = await client.rpc.models.list({ gitHubToken: pair.accessToken });
    listed = models.length;
    answers["the models are listed"] = listed > 0 ? "yes" : "no";
    const chosen = pick(models as Parameters<typeof pick>[0]);
    for (const [index, model] of chosen.entries()) {
      if (signal.aborted) break;
      step(`Sending a made-up message, ${index + 1} of ${chosen.length}.`);
      modelNow = model;
      sessions.push(await tryModel(client, model));
    }
    answers["a reply came"] = sessions.some(({ replied }) => replied === true) ? "yes" : "no";
  } catch (error) {
    problems.push(problem("check", error));
  }
  if (signal.aborted) {
    stop();
    return { status: "stopped" };
  }
  // A few seconds more: what's sent after a reply, usage reports say, is seen too.
  step("Watching for a few seconds more.");
  await new Promise((resolve) => setTimeout(resolve, 8_000));
  const connections = watcher.result();
  await Promise.race([
    client?.stop().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  stop();
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (signal.aborted) return { status: "stopped" };

  if (rehearsal?.plant === true) writeFileSync(join(run, PLANTED_FILE), pair.accessToken);
  const { found, unread, files } = searchFolder(options.data, secrets);
  rmSync(run, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

  const judged = requests.filter((each) => each.oursAlone !== "nothing to read");
  const wanted = sessions.length > 0 && sessions.every(({ requests: count }) => Number(count) > 0);
  answers["every request is ours alone"] = judged.some((each) => each.oursAlone === "no")
    ? "no"
    : !wanted || judged.some((each) => each.oursAlone === "not read")
      ? "not answered"
      : "yes";
  answers["the runtime's report of the system text matches"] =
    sessions.length === 0
      ? "not answered"
      : sessions.every(
            ({ systemReports, systemOurs }) => systemReports === systemOurs && systemOurs !== 0,
          )
        ? "yes"
        : "no";
  answers["every connection is explained"] = !connections.works
    ? "not answered"
    : connections.unexplained.length === 0 && !connections.udp
      ? "yes"
      : "no";

  const record: CheckRecord = {
    check: "github-copilot-signed-in",
    rehearsal: rehearsal !== undefined,
    versions: {
      electron: process.versions.electron ?? "",
      node: process.versions.node,
      sdk: "2.0.16",
    },
    answers,
    hosts: hosts.list(),
    connections,
    modelsListed: listed,
    sessions,
    requests,
    tokensOnDisk:
      found > 0 ? `yes: ${found} files` : `no: ${files} files searched, ${unread} unreadable`,
    problems,
  };
  // The last guard: none of these may be in what's shown or saved.
  const text = JSON.stringify(record).toLowerCase();
  // What the model wrote counts as a sentence only: one word of it can be a tool's name, and the
  // person runs this once.
  const written = [...said].filter((each) => each.length > 12 && /\s/.test(each));
  const never = [...secrets, MESSAGE, ours.system, TOOL_ANSWER, ...local, ...written];
  const leaked = never.some((each) => each.length > 2 && text.includes(each.toLowerCase()));
  return leaked ? { status: "unsafe-record" } : { status: "recorded", record };

  async function tryModel(runtime: CopilotClient, model: string) {
    const before = requests.length;
    const errors: string[] = [];
    let systemReports = 0;
    let systemOurs = 0;
    let toolCalls = 0;
    let replied = false;
    let toolsReported = "not read";
    try {
      const session = await runtime.createSession({
        model,
        clientName: "webforge",
        workingDirectory: join(run, "work"),
        systemMessage: { mode: "replace", content: ours.system },
        tools: {
          availableTools: tools.map((tool) => `custom:${tool.function.name}`),
          definitions: tools.map(({ function: { name, description, parameters } }) => ({
            name,
            description,
            parameters: parameters as Record<string, unknown>,
            handler: () => {
              toolCalls += 1;
              return {
                textResultForLlm: TOOL_ANSWER,
                resultType: "success" as const,
                skipLargeOutputProcessing: true,
              };
            },
          })),
        },
        hooks: {
          enableHostHooks: false,
          handlers: {
            onUserPromptTransformed: ({ prompt }) => ({ modifiedTransformedPrompt: prompt }),
          },
        },
        github: {
          telemetryEnabled: false,
          tokenProvider: () => ({
            kind: "token",
            accessToken: pair.accessToken,
            expiresIn: Math.floor((pair.accessEnds - Date.now()) / 1000),
          }),
        },
        permissions: {
          onRequest: (request) =>
            request.kind === "custom-tool" ? { kind: "approve-once" } : { kind: "reject" },
        },
        execution: { maxToolTurns: 4 },
        events: {
          streaming: true,
          onEvent: ({ type, data }) => {
            if (type === "system.message") {
              systemReports += 1;
              if ((data as { content?: string }).content === ours.system) systemOurs += 1;
            } else if (type === "assistant.message") {
              const { content, toolRequests = [] } = data as {
                content?: string;
                toolRequests?: { arguments?: unknown }[];
              };
              if (content !== undefined && content !== "") {
                said.add(content);
                if (toolRequests.length === 0) replied = true;
              }
              for (const { arguments: args } of toolRequests) {
                leaves(args, said);
                if (args !== undefined) said.add(compact(JSON.stringify(args)));
              }
            } else if (type === "assistant.reasoning") {
              leaves(data, said);
            } else if (type === "session.error") {
              const { errorType, statusCode } = data as { errorType?: string; statusCode?: number };
              errors.push(`${nameOf(errorType ?? "")} ${statusCode ?? ""}`.trim());
            }
          },
        },
        state: {
          infiniteSessions: { enabled: false },
          skipEmbeddingRetrieval: true,
          enableCrossSessionStore: false,
          createSessionFsProvider: memoryFiles,
        },
      });
      try {
        const { tools: current } = await session.rpc.tools.getCurrentMetadata();
        const names = (current ?? []).map((tool) => tool.name);
        const same = names.length === tools.length && names.every((name) => ours.tools.has(name));
        toolsReported = same ? "ours alone" : `not ours alone: ${names.length}`;
      } catch {
        toolsReported = "not read";
      }
      await session.sendAndWait({ prompt: ours.message }, SESSION_MS);
      await session.disconnect();
    } catch (error) {
      errors.push(problem("session", error));
    }
    return {
      model: nameOf(model),
      replied,
      toolCalls,
      requests: requests.slice(before).filter((each) => each.oursAlone !== "nothing to read")
        .length,
      systemReports,
      systemOurs,
      toolsReported,
      errors: errors.join("; "),
    };
  }
}
