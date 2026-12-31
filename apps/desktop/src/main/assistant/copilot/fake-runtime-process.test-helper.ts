import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";

/**
 * The program {@link fakeRuntime} starts in place of Copilot's runtime (6.37c): it speaks the SDK's
 * protocol over the pipe (JSON-RPC, each message with its length before it), as much of it as the
 * assistant uses, and does what the test's plan says. A session's events, their order and their
 * fields are those the pinned runtime was seen to send (25 Dec 2026). Node runs this file itself, so
 * it imports nothing of Webforge's.
 */

/** What the program does. Read again at each request, so a test may change it part way through. */
export type RuntimePlan = {
  /** `exits` at once, as one that's blocked; `hangs`, and never answers. */
  readonly start?: "exits" | "hangs";
  /** Asked to stop, or whether it still runs, it says nothing, and goes on when its pipe closes. */
  readonly deaf?: boolean;
  /** Its list of models, or `refused`. */
  readonly models?: readonly unknown[] | "refused" | "hangs";
  /** Where a session opened from now asks its model: `fakeModel`'s address, in the test itself. */
  readonly model?: string;
  /** What becomes of a new session: refused as GitHub refuses a token, or never answered. */
  readonly session?: "refused" | "hangs";
  /** A tool of the runtime's own in its list. */
  readonly ownTool?: string;
  /** The system text it sends, in place of the one it's given. */
  readonly system?: string;
  /** Runs a call to a name that isn't offered, as if it had such a tool. */
  readonly runsAny?: boolean;
};

/** What the model does at one of its calls, as a test's own function says. */
export type FakeTurn = {
  /** Sent before its words. */
  readonly thinking?: string;
  readonly text?: string;
  /** The tools it calls. One whose input isn't an object, or lacks a field, never reaches ours. */
  readonly calls?: readonly { readonly name: string; readonly input?: unknown }[];
  /** Cut at the model's own limit: the runtime asks it to go on. */
  readonly finish?: "length";
  /** Sends its words, then nothing more. */
  readonly hangs?: boolean;
  /** Refused by GitHub, with this status, or with an error's type and no status. */
  readonly refused?: number | string;
};

/** What the model is sent at each of its calls, in the form an OpenAI-style server takes. */
export type ModelRequest = {
  readonly messages: readonly { readonly role: string; readonly content: string | null }[];
  readonly tools: readonly unknown[];
};

/** What the program notes of itself, a line each: its start first, then each request. */
export type RuntimeNote =
  | {
      readonly pid: number;
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly folder: string;
    }
  | { readonly method: string; readonly params: unknown };

/** The files, in the program's own folder, that a test and it share. */
export const PLAN_FILE = "plan.json";
export const NOTES_FILE = "notes.jsonl";
/** Where the real runtime writes the account it is signed in with, in its `copilot` cache folder. */
export const ACCOUNT_FILE = "copilot-user-cache.json";

type Message = {
  readonly id?: number;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
};

/** The parts of a session's options the program goes by. */
type SessionParams = {
  readonly sessionId: string;
  readonly model: string;
  readonly systemMessage: { readonly content: string };
  readonly tools: {
    readonly definitions?: readonly {
      readonly name: string;
      readonly description: string;
      readonly parameters: { readonly required?: readonly string[] };
    }[];
  };
  readonly github: { readonly tokenProviderRegistrationId?: string };
  readonly execution: { readonly maxToolTurns?: number };
};

/** How the program speaks to whoever started it. */
type Wire = {
  readonly send: (message: object) => void;
  /** Asks something of it, and gives its answer. */
  readonly ask: (method: string, params: object) => Promise<unknown>;
  readonly plan: () => RuntimePlan;
};

/** Asks the test's model for its next turn: over HTTP, as the runtime asks GitHub's. */
const turnOf = (address: string, body: ModelRequest): Promise<FakeTurn> =>
  new Promise((resolve, reject) => {
    const asked = httpRequest(address, { method: "POST" }, async (response) => {
      const parts: Buffer[] = [];
      for await (const part of response) parts.push(part);
      resolve(JSON.parse(Buffer.concat(parts).toString("utf8")));
    });
    asked.on("error", reject);
    asked.end(JSON.stringify(body));
  });

/** A refusal's `session.error`, by what the model's service answered: no message is a real one. */
const errorData = (refused: number | string) =>
  typeof refused === "string"
    ? { errorType: refused, message: "MADE-UP-ERROR" }
    : {
        errorType: refused === 401 || refused === 403 ? "authentication" : "query",
        statusCode: refused,
        message: "MADE-UP-ERROR",
      };

/** A call's input as the runtime reports it: an empty one for arguments that aren't an object. */
const readable = (input: unknown): object =>
  typeof input === "object" && input !== null && !Array.isArray(input) ? input : {};

/** One session: what the program does for each of its requests. */
function createSession(params: SessionParams, { send, ask, plan }: Wire) {
  const { sessionId } = params;
  const offered = params.tools.definitions ?? [];
  // Its own to the end: one that has ended may ask once more, once the next test has its own model.
  const { model: address = "" } = plan();
  let over = false;
  let lastEvent: string | null = null;
  const event = (type: string, data: object) => {
    const id = randomUUID();
    const timestamp = new Date().toISOString();
    const sent = { type, data, id, timestamp, parentId: lastEvent };
    if (!over) send({ method: "session.event", params: { sessionId, event: sent } });
    lastEvent = id;
    return sent;
  };
  /** What the program waits to be told, by the request's id. */
  const waiting = new Map<string, (result: unknown) => void>();
  const told = (requestId: string) =>
    new Promise<unknown>((resolve) => waiting.set(requestId, resolve));

  /** One call, from its permission to its result: the text the model reads. */
  const run = async (toolCallId: string, name: string, input: unknown): Promise<string> => {
    const complete = (success: boolean, content: string) => {
      event("tool.execution_complete", {
        toolCallId,
        success,
        ...(success ? { result: { content } } : { error: { message: content } }),
      });
      return content;
    };
    const tool = offered.find((each) => each.name === name);
    if (tool === undefined) {
      return plan().runsAny === true
        ? complete(true, "Done")
        : complete(false, `Tool '${name}' does not exist.`);
    }
    // The runtime holds a call to the tool's own schema, and answers one that doesn't fit itself.
    const missing = (tool.parameters.required ?? []).some(
      (field) => !Object.hasOwn(readable(input), field),
    );
    if (readable(input) !== input || missing) {
      return complete(false, "The arguments are not valid.");
    }
    const permission = randomUUID();
    const allowed = told(permission);
    event("permission.requested", {
      requestId: permission,
      permissionRequest: { kind: "custom-tool", toolCallId, toolName: name, args: input },
    });
    const decision = (await allowed) as { readonly kind?: string };
    if (decision.kind !== "approve-once") return complete(false, "Refused.");
    const requestId = randomUUID();
    const answered = told(requestId);
    event("external_tool.requested", {
      ...{ requestId, sessionId, toolCallId, toolName: name, arguments: input },
      hasHandler: true,
    });
    const result = (await answered) as {
      readonly textResultForLlm: string;
      readonly resultType: string;
    };
    return complete(result.resultType === "success", result.textResultForLlm);
  };

  /** Runs one message: each model call and its tools, until the model calls none. */
  const talk = async (prompt: string): Promise<object> => {
    const messageId = randomUUID();
    const messages: { role: string; content: string | null; [more: string]: unknown }[] = [
      { role: "system", content: params.systemMessage.content },
      { role: "user", content: prompt },
    ];
    const user = event("user.message", { content: prompt, messageId });
    // As the runtime keeps its conversation: in the files it's given, which are ours to hold.
    void ask("sessionFs.appendFile", {
      sessionId,
      path: "/state/events.jsonl",
      content: `${JSON.stringify(user)}\n`,
    });
    event("system.message", {
      role: "system",
      content: plan().system ?? params.systemMessage.content,
    });
    for (let call = 1; ; call++) {
      const turnId = String(call - 1);
      if (call > (params.execution.maxToolTurns ?? Number.POSITIVE_INFINITY)) {
        event("session.error", { errorType: "max_tool_turns", message: "MADE-UP-ERROR" });
        throw new Error("MADE-UP-ERROR");
      }
      // Told to stop, it asks the model nothing more.
      if (over) await new Promise(() => undefined);
      event("assistant.turn_start", { turnId });
      event("model.call_start", { turnId, model: params.model });
      const tools = offered.map(({ name, description, parameters }) => ({
        type: "function",
        function: { name, description, parameters },
      }));
      const turn = await turnOf(address, { messages, tools });
      if (turn.refused !== undefined) {
        if (typeof turn.refused === "number") {
          event("model.call_failure", { model: params.model, statusCode: turn.refused });
        }
        if (turn.refused === 429) await new Promise(() => undefined); // It waits, and tries again.
        event("session.error", errorData(turn.refused));
        throw new Error("MADE-UP-ERROR");
      }
      const said = randomUUID();
      if (turn.thinking !== undefined) {
        event("assistant.reasoning_delta", { reasoningId: said, deltaContent: turn.thinking });
      }
      if (turn.text !== undefined) {
        event("assistant.streaming_delta", { totalResponseSizeBytes: turn.text.length });
        event("assistant.message_start", { messageId: said });
        // In two pieces, as a model sends more than one.
        const half = Math.ceil(turn.text.length / 2);
        for (const piece of [turn.text.slice(0, half), turn.text.slice(half)]) {
          if (piece !== "") {
            event("assistant.message_delta", { messageId: said, deltaContent: piece });
          }
        }
      }
      if (turn.hangs === true) await new Promise(() => undefined);
      const calls = (turn.calls ?? []).map(({ name, input = {} }, index) => ({
        toolCallId: `call-${call}-${index}`,
        name,
        input,
      }));
      // As it writes each call: its name first, then its input a piece at a time.
      for (const { toolCallId, name, input } of calls) {
        event("assistant.tool_call_delta", { toolCallId, toolName: name, inputDelta: "" });
        event("assistant.tool_call_delta", { toolCallId, inputDelta: JSON.stringify(input) });
      }
      event("assistant.usage", {
        model: params.model,
        finishReason: turn.finish ?? (calls.length > 0 ? "tool_calls" : "stop"),
      });
      const message = event("assistant.message", {
        messageId: said,
        originatingMessageId: messageId,
        content: turn.text ?? "",
        toolRequests: calls.map(({ toolCallId, name, input }) => ({
          ...{ toolCallId, name, arguments: readable(input), type: "function" },
        })),
      });
      messages.push({
        role: "assistant",
        content: turn.text ?? null,
        ...(calls.length === 0
          ? {}
          : {
              tool_calls: calls.map(({ toolCallId, name, input }) => ({
                id: toolCallId,
                type: "function",
                function: { name, arguments: JSON.stringify(input) },
              })),
            }),
      });
      if (calls.length === 0 && turn.finish !== "length") {
        event("assistant.turn_end", { turnId });
        event("assistant.idle", {});
        event("session.idle", { mode: "interactive" });
        return { messageId, aborted: false, response: message, completionEventId: lastEvent };
      }
      for (const { toolCallId, name, input } of calls) {
        event("tool.execution_start", {
          ...{ toolCallId, toolName: name, arguments: readable(input), turnId },
        });
      }
      // Together, and in another order than asked, as the runtime starts them in any.
      const results = await Promise.all(
        calls
          .toReversed()
          .map(async ({ toolCallId, name, input }) => [
            toolCallId,
            await run(toolCallId, name, input),
          ]),
      );
      for (const { toolCallId } of calls) {
        const content = results.find(([id]) => id === toolCallId)?.[1] ?? "";
        messages.push({ role: "tool", tool_call_id: toolCallId, content });
      }
      event("assistant.turn_end", { turnId });
    }
  };

  let stop: (result: object) => void = () => undefined;
  return {
    /** The answer to one of its requests: rejects if the program would refuse it. */
    answer: async (method: string, params: unknown): Promise<unknown> => {
      const { prompt, requestId, result } = params as {
        readonly prompt?: string;
        readonly requestId?: string;
        readonly result?: unknown;
      };
      switch (method) {
        case "session.options.update":
          return { success: true };
        case "session.tools.initializeAndValidate":
          return {};
        case "session.tools.getCurrentMetadata": {
          const { ownTool } = plan();
          const own = ownTool === undefined ? [] : [{ name: ownTool, description: "" }];
          return { tools: [...offered, ...own] };
        }
        case "session.sendAndWait": {
          const stopped = new Promise<object>((resolve) => {
            stop = resolve;
          });
          return await Promise.race([talk(prompt ?? ""), stopped]);
        }
        case "session.permissions.handlePendingPermissionRequest":
        case "session.tools.handlePendingToolCall":
          waiting.get(requestId ?? "")?.(result);
          return { success: true };
        case "session.abort":
        case "session.detach":
          over = true;
          stop({ messageId: "", aborted: true });
          return { success: true };
        default:
          throw new Error(`Unhandled method ${method}`);
      }
    },
  };
}

/** Runs the program, its plan and notes in `dir`. */
export function runFakeRuntime(dir: string): void {
  const plan = planReader(dir);
  const note = (line: RuntimeNote) =>
    appendFileSync(join(dir, NOTES_FILE), `${JSON.stringify(line)}\n`);
  note({ pid: process.pid, args: process.argv.slice(2), env: process.env, folder: process.cwd() });
  // As the real one does: who is signed in, in the folder it's given for the computer's own data.
  const cache = join(process.env.LOCALAPPDATA ?? process.cwd(), "copilot");
  mkdirSync(cache, { recursive: true });
  writeFileSync(join(cache, ACCOUNT_FILE), JSON.stringify({ login: "made-up-person" }));
  if (plan().start === "exits") {
    // The SDK puts what a program last wrote in its error's message: never ours to log.
    process.stderr.write("MADE-UP-LAST-WORDS\n");
    process.exit(1);
  }

  const send = (message: object) => {
    const text = JSON.stringify({ jsonrpc: "2.0", ...message });
    process.stdout.write(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
  };
  const asked = new Map<number, (result: unknown) => void>();
  const ask = (method: string, params: object) =>
    new Promise<unknown>((resolve) => {
      const id = asked.size + 1;
      asked.set(id, resolve);
      send({ id, method, params });
    });
  const sessions = new Map<string, ReturnType<typeof createSession>>();

  /** A new session, once it has a token: GitHub is asked about it, and says yes unless told not. */
  const open = async (params: SessionParams): Promise<object> => {
    const { sessionId } = params;
    const token = (await ask("gitHubToken.getToken", {
      registrationId: params.github.tokenProviderRegistrationId,
      host: "https://github.com",
      sessionId,
      reason: "initial",
    })) as { readonly kind?: string };
    note({ method: "gitHubToken.getToken", params: token });
    if (plan().session === "hangs") await new Promise(() => undefined);
    if (token.kind !== "token" || plan().session === "refused") throw new Error("MADE-UP-REFUSAL");
    sessions.set(sessionId, createSession(params, { send, ask, plan }));
    return { sessionId, capabilities: {} };
  };

  const answer = async ({ id, method = "", params }: Message) => {
    note({ method, params });
    const now = plan();
    const reply = (result: unknown) => send({ id, result });
    const refuse = (message: string, code = -32603) => send({ id, error: { code, message } });
    if (now.start === "hangs") return;
    if (now.deaf === true && method !== "connect" && method !== "sessionFs.setProvider") return;
    switch (method) {
      case "connect":
        return reply({ ok: true, protocolVersion: 4, version: "0.0.0" });
      case "ping":
        return reply({ message: "", timestamp: new Date().toISOString(), protocolVersion: 4 });
      case "sessionFs.setProvider":
        return reply({ success: true });
      case "models.list":
        if (now.models === "hangs") return;
        if (now.models === "refused") return refuse("MADE-UP-REFUSAL");
        return reply({ models: now.models ?? [] });
      case "runtime.shutdown":
        return reply({});
      case "session.create":
        return open(params as SessionParams).then(reply, () => refuse("MADE-UP-REFUSAL"));
    }
    const session = sessions.get((params as { sessionId?: string } | undefined)?.sessionId ?? "");
    if (session === undefined) return refuse(`Unhandled method ${method}`, -32601);
    return session.answer(method, params).then(reply, () => refuse("MADE-UP-ERROR"));
  };

  let waiting = Buffer.alloc(0);
  process.stdin.on("data", (part: Buffer) => {
    waiting = Buffer.concat([waiting, part]);
    for (;;) {
      const head = waiting.indexOf("\r\n\r\n");
      if (head < 0) return;
      const length = Number(/Content-Length: (\d+)/i.exec(waiting.toString("utf8", 0, head))?.[1]);
      const end = head + 4 + length;
      if (waiting.length < end) return;
      const message: Message = JSON.parse(waiting.toString("utf8", head + 4, end));
      waiting = waiting.subarray(end);
      if (message.method !== undefined) void answer(message);
      else if (message.id !== undefined) asked.get(message.id)?.(message.result);
    }
  });
  process.stdin.on("end", () => {
    if (plan().deaf !== true) process.exit(0);
  });
  // A deaf one outlives its pipe.
  setInterval(() => undefined, 60_000);
}

/**
 * Reads the plan the program in `dir` has, as it is now. The test rewrites the file while the program
 * runs, so it can be read empty or half-written (#3189): the plan before holds until the new one is
 * whole.
 */
export function planReader(dir: string): () => RuntimePlan {
  let whole: RuntimePlan | undefined;
  return () => {
    try {
      whole = JSON.parse(readFileSync(join(dir, PLAN_FILE), "utf8")) as RuntimePlan;
    } catch (error) {
      if (whole === undefined || !(error instanceof SyntaxError)) throw error;
    }
    return whole;
  };
}

/** Writes `plan` where the program in `dir` reads it. */
export const writePlan = (dir: string, plan: RuntimePlan): void =>
  writeFileSync(join(dir, PLAN_FILE), JSON.stringify(plan));
