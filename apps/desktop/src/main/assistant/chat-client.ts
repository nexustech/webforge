import { z } from "zod";
import type { AssistantErrorCode, ModelPrices } from "../../shared/ipc/assistant.js";

/**
 * The assistant's one model client (6.9a, ADR 0026 §1–§2): OpenAI-compatible Chat Completions,
 * streamed over SSE, for OpenRouter, a local server (Ollama, LM Studio) or any server the person
 * names. No AI SDK: a `fetch` (Electron's `net.fetch` in the app, for the system's proxy) whose
 * every chunk zod checks. Nothing here logs or keeps what it sends or receives.
 */

/** A message of the conversation, as Chat Completions takes it. */
export type ChatMessage =
  | { readonly role: "system" | "user"; readonly content: string }
  | {
      readonly role: "assistant";
      readonly content: string | null;
      readonly tool_calls?: readonly ChatToolCall[];
    }
  | { readonly role: "tool"; readonly tool_call_id: string; readonly content: string };

/** A tool the model may call: an MCP tool's name, description and JSON Schema, one to one. */
export type ChatTool = {
  readonly type: "function";
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: Readonly<Record<string, unknown>>;
  };
};

/** A tool call the model proposed, put together from its streamed pieces. */
export type ChatToolCall = {
  readonly id: string;
  readonly type: "function";
  readonly function: { readonly name: string; readonly arguments: string };
};

/** Where requests go, and how. */
export type ChatEndpoint = {
  /** Up to `/v1` (or OpenRouter's `/api/v1`), without a trailing slash. */
  readonly baseUrl: string;
  /** Sent as `Authorization: Bearer`; none for a local server. */
  readonly key?: string | undefined;
  /**
   * How long the server may take to send anything (#2650): set for one on this computer or the
   * local network, which reads the whole prompt first. Without it, the stall rule's idle limit
   * ({@link streamChatWithin}).
   */
  readonly firstChunkMs?: number | undefined;
  /** OpenRouter: its privacy fields and its title header (ADR 0026 §2). */
  readonly openRouter?:
    | {
        /** The app's name, for OpenRouter's `X-OpenRouter-Title`. It carries no content. */
        readonly title: string;
        /** Advanced's *Allow models that may keep requests*: drops `zdr` and `data_collection`. */
        readonly allowRetaining: boolean;
      }
    | undefined;
  /**
   * The model's price per token, where known: what a call cut part-way is estimated from when
   * OpenRouter can't say what it billed (#2670).
   */
  readonly pricesUsd?: ModelPrices | undefined;
};

export type ChatRequest = {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly tools?: readonly ChatTool[];
  /** Per model call (ADR 0026 §5). */
  readonly maxTokens: number;
  readonly signal?: AbortSignal;
  /** Called for each streamed chunk, text or not: a caller's idle timeout starts again (6.9b). */
  readonly onActivity?: () => void;
};

/**
 * What's known of a model call that ended part-way after the server took it (#2670): by Stop or
 * Cancel, a time limit, or a failure mid-stream. The provider may have billed it all the same.
 */
export type CutCall = {
  /** OpenRouter's generation id, from `X-Generation-Id` or else the first chunk's `id`. */
  readonly generationId: string | null;
  /** The cost its usage chunk gave, where that came before the end. */
  readonly costUsd: number | null;
  /** Whether any text, tool call or reasoning was streamed. */
  readonly streamed: boolean;
  /**
   * Whether the server ended it, with an error chunk: any other end is one Webforge made (Stop,
   * Cancel, a time limit, a stream it couldn't read or that broke off), as Cancel ends a call.
   */
  readonly serverEnded: boolean;
  /** What the estimate goes by: the request's length, and the most tokens it asked for. */
  readonly promptChars: number;
  readonly maxTokens: number;
};

/** How the model call ended. */
export type ChatResult =
  | {
      readonly status: "done";
      readonly text: string;
      readonly toolCalls: readonly ChatToolCall[];
      /** `stop`, `tool_calls`, `length` (the `max_tokens` ran out), or another the server gives. */
      readonly finish: string;
      readonly usage: {
        readonly promptTokens: number;
        readonly completionTokens: number;
        /** OpenRouter's `usage.cost`, in US dollars; null where the server gives none. */
        readonly costUsd: number | null;
      };
    }
  | {
      readonly status: "aborted";
      readonly text: string;
      /**
       * Absent when it ended before the server answered: with no generation to look up, nothing is
       * counted, though the request may have reached it.
       */
      readonly cut?: CutCall;
    }
  | {
      readonly status: "failed";
      readonly error: AssistantErrorCode;
      readonly httpStatus?: number;
      /** Absent when the server refused it, or never answered. */
      readonly cut?: CutCall;
    };

/** The most text one reply's streamed chunks may add up to, a guard against a runaway server. */
const TEXT_MAX_CHARS = 200_000;

/** One streamed chunk: only what the client reads, and anything else a server adds let through. */
const chunkSchema = z.looseObject({
  /** OpenRouter's generation id, on each chunk; one it can't use, from another server, ignored. */
  id: z.string().max(200).nullish().catch(undefined),
  choices: z
    .array(
      z.looseObject({
        delta: z
          .looseObject({
            content: z.string().nullish(),
            /** A reasoning model's thinking, as OpenRouter and some servers stream it: billed too. */
            reasoning: z.string().nullish().catch(undefined),
            reasoning_content: z.string().nullish().catch(undefined),
            /** Its thinking in pieces, some of them encrypted, as some of OpenRouter's models give it. */
            reasoning_details: z.array(z.unknown()).nullish().catch(undefined),
            tool_calls: z
              .array(
                z.looseObject({
                  index: z.int().nonnegative().max(100),
                  id: z.string().max(200).nullish(),
                  function: z
                    .looseObject({
                      name: z.string().max(200).nullish(),
                      arguments: z.string().nullish(),
                    })
                    .nullish(),
                }),
              )
              .nullish(),
          })
          .nullish(),
        finish_reason: z.string().max(50).nullish(),
      }),
    )
    .nullish(),
  usage: z
    .looseObject({
      prompt_tokens: z.number().nonnegative().nullish(),
      completion_tokens: z.number().nonnegative().nullish(),
      cost: z.number().nonnegative().nullish(),
    })
    .nullish(),
  /** A failure part way through the stream, as OpenRouter sends one. */
  error: z.looseObject({ code: z.union([z.number(), z.string()]).nullish() }).nullish(),
});

/** Whether `url` is on this computer: `localhost`, `127.0.0.1` or `[::1]` (ADR 0026 §2). */
export function isLoopback(url: string): boolean {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Whether a key may be sent to `baseUrl`: over `https:`, or to a server on this computer. A key
 * over plain `http:` to anywhere else could be read on the way, with everything sent beside it.
 */
export function keySafeAt(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).protocol === "https:" || isLoopback(baseUrl);
  } catch {
    return false;
  }
}

/** What an HTTP status means for the person (ADR 0026 §7's codes). */
function errorForStatus(status: number): AssistantErrorCode {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 402) return "no-credit";
  if (status === 429) return "rate-limited";
  if (status === 404) return "model-unavailable";
  return "provider-error";
}

/** The request's headers: the key, and for OpenRouter its title. */
function headersFor(endpoint: ChatEndpoint): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "text/event-stream",
  };
  if (endpoint.key !== undefined) headers.authorization = `Bearer ${endpoint.key}`;
  if (endpoint.openRouter !== undefined) headers["x-openrouter-title"] = endpoint.openRouter.title;
  return headers;
}

/** The request's body: OpenRouter's privacy fields and cost unless Advanced allows otherwise. */
export function bodyFor(endpoint: ChatEndpoint, request: ChatRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: request.model,
    messages: request.messages,
    stream: true,
    max_tokens: request.maxTokens,
    stream_options: { include_usage: true },
  };
  if (request.tools !== undefined && request.tools.length > 0) body.tools = request.tools;
  if (endpoint.openRouter !== undefined) {
    body.usage = { include: true };
    if (!endpoint.openRouter.allowRetaining) {
      body.provider = { zdr: true, data_collection: "deny" };
    }
  }
  return body;
}

/** The `data:` payloads of an SSE stream, as they arrive; comments and other fields skipped. */
async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffered = "";
  for await (const bytes of body) {
    buffered += decoder.decode(bytes, { stream: true });
    for (let end = buffered.indexOf("\n"); end !== -1; end = buffered.indexOf("\n")) {
      const line = buffered.slice(0, end).replace(/\r$/, "");
      buffered = buffered.slice(end + 1);
      if (line.startsWith("data:")) yield line.slice(5).trimStart();
    }
  }
  const last = (buffered + decoder.decode()).replace(/\r$/, "");
  if (last.startsWith("data:")) yield last.slice(5).trimStart();
}

/**
 * Sends one model call and streams its text to `onText` as it comes; puts the tool calls together
 * from their pieces. Never throws: a failure is a result, with §7's code.
 */
export async function streamChat(
  fetchFn: typeof fetch,
  endpoint: ChatEndpoint,
  request: ChatRequest,
  onText: (delta: string) => void,
): Promise<ChatResult> {
  let text = "";
  const aborted = () => request.signal?.aborted === true;
  // Checked here, so no caller can send a key where it could be read on the way (#976).
  if (endpoint.key !== undefined && !keySafeAt(endpoint.baseUrl)) {
    return { status: "failed", error: "insecure-server" };
  }
  const body = JSON.stringify(bodyFor(endpoint, request));
  let response: Response;
  try {
    response = await fetchFn(`${endpoint.baseUrl}/chat/completions`, {
      method: "POST",
      headers: headersFor(endpoint),
      body,
      signal: request.signal ?? null,
    });
  } catch {
    return aborted() ? { status: "aborted", text } : { status: "failed", error: "offline" };
  }
  if (!response.ok || response.body === null) {
    await response.body?.cancel().catch(() => undefined);
    return {
      status: "failed",
      error: errorForStatus(response.status),
      httpStatus: response.status,
    };
  }

  const calls = new Map<number, { id: string; name: string; arguments: string }>();
  let finish = "stop";
  let usage: Extract<ChatResult, { status: "done" }>["usage"] = {
    promptTokens: 0,
    completionTokens: 0,
    costUsd: null,
  };
  // From here the server has the call, and may bill it however it ends (#2670).
  let generationId = response.headers.get("x-generation-id");
  let streamed = false;
  let serverEnded = false;
  const cut = (): CutCall => ({
    generationId,
    costUsd: usage.costUsd,
    streamed,
    serverEnded,
    promptChars: body.length,
    maxTokens: request.maxTokens,
  });
  const failed = (error: AssistantErrorCode): ChatResult => ({
    status: "failed",
    error,
    cut: cut(),
  });
  const stopped = (): ChatResult => ({ status: "aborted", text, cut: cut() });
  try {
    for await (const data of sseData(response.body)) {
      // Stop: read nothing more, even from a server that goes on sending. Leaving the loop
      // cancels the stream.
      if (aborted()) return stopped();
      request.onActivity?.();
      if (data === "[DONE]") break;
      let json: unknown;
      try {
        json = JSON.parse(data);
      } catch {
        return failed("provider-error");
      }
      const chunk = chunkSchema.safeParse(json);
      if (!chunk.success) return failed("provider-error");
      const { id, choices, usage: used, error } = chunk.data;
      if (generationId === null && typeof id === "string" && id !== "") generationId = id;
      if (error !== undefined && error !== null) {
        serverEnded = true;
        return failed(
          typeof error.code === "number" ? errorForStatus(error.code) : "provider-error",
        );
      }
      for (const choice of choices ?? []) {
        const delta = choice.delta;
        if (
          (delta?.reasoning ?? "") !== "" ||
          (delta?.reasoning_content ?? "") !== "" ||
          (delta?.reasoning_details ?? []).length > 0
        ) {
          streamed = true;
        }
        if (typeof delta?.content === "string" && delta.content !== "") {
          streamed = true;
          if (text.length + delta.content.length > TEXT_MAX_CHARS) return failed("provider-error");
          text += delta.content;
          onText(delta.content);
        }
        for (const piece of delta?.tool_calls ?? []) {
          streamed = true;
          const call = calls.get(piece.index) ?? { id: "", name: "", arguments: "" };
          if (typeof piece.id === "string" && piece.id !== "") call.id = piece.id;
          call.name += piece.function?.name ?? "";
          call.arguments += piece.function?.arguments ?? "";
          if (call.arguments.length > TEXT_MAX_CHARS) return failed("provider-error");
          calls.set(piece.index, call);
        }
        if (typeof choice.finish_reason === "string") finish = choice.finish_reason;
      }
      if (used !== undefined && used !== null) {
        usage = {
          promptTokens: used.prompt_tokens ?? 0,
          completionTokens: used.completion_tokens ?? 0,
          costUsd: used.cost ?? null,
        };
      }
    }
  } catch {
    return aborted() ? stopped() : failed("offline");
  }
  if (aborted()) return stopped();

  const toolCalls: ChatToolCall[] = [...calls.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, call]) => ({
      // A server that gives no id (some local ones) gets one, so its result can name it.
      id: call.id === "" ? `call-${index}` : call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments === "" ? "{}" : call.arguments },
    }));
  if (toolCalls.some((call) => call.function.name === "")) return failed("provider-error");
  return { status: "done", text, toolCalls, finish, usage };
}

/** How long a model call may send nothing before it's given up on as `offline` (6.9b). */
export const IDLE_MS = 60_000;

/**
 * How long a model call may take (#2660): `idleMs`, the stall rule, gives the server
 * `endpoint.firstChunkMs` (or `idleMs`) to send its first chunk, then `idleMs` between chunks;
 * `totalMs` limits the whole call.
 */
export type CallLimit = { readonly idleMs: number } | { readonly totalMs: number };

/**
 * {@link streamChat} within `limit`: a call past it ends as `aborted`, as `request.signal` ends
 * it, and the caller tells the two apart by its own signal. Every streamed chunk starts the idle
 * time again, text or not: a reasoning model's thinking counts, and so would a server's keep-alive.
 */
export async function streamChatWithin(
  fetchFn: typeof fetch,
  endpoint: ChatEndpoint,
  request: ChatRequest & { readonly signal: AbortSignal },
  onText: (delta: string) => void,
  limit: CallLimit,
): Promise<ChatResult> {
  const over = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const overIn = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => over.abort(), ms);
  };
  const idleMs = "idleMs" in limit ? limit.idleMs : undefined;
  overIn("idleMs" in limit ? (endpoint.firstChunkMs ?? limit.idleMs) : limit.totalMs);
  try {
    return await streamChat(
      fetchFn,
      endpoint,
      {
        ...request,
        signal: AbortSignal.any([request.signal, over.signal]),
        onActivity: () => {
          if (idleMs !== undefined) overIn(idleMs);
          request.onActivity?.();
        },
      },
      onText,
    );
  } finally {
    clearTimeout(timer);
  }
}
