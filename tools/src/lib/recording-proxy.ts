// A proxy that sits between a model's client (the assistant, or `ai-briefs app`) and an
// OpenAI-style model server (LM Studio, Ollama, OpenRouter), passes everything through unchanged,
// and records each chat call's numbers: never a prompt, a reply, a tool's arguments or a site's
// text (CLAUDE.md: never log site content). For trial 5.63 (#2177).
// Imported as `@webforge/tools/lib/recording-proxy`.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";

/** One chat call's numbers, as the proxy records them. */
export type CallRecord = {
  readonly kind: "call";
  readonly at: string;
  readonly ms: number;
  readonly status: number;
  readonly stream: boolean;
  /** The `max_tokens` the client asked for, or null when it set none. */
  readonly maxTokens: number | null;
  readonly promptTokens: number | null;
  readonly completionTokens: number | null;
  /** Of `completionTokens`, those a thinking model spent before answering, where reported. */
  readonly reasoningTokens: number | null;
  /** `length` means the call hit its `max_tokens`. */
  readonly finishReason: string | null;
  readonly toolCalls: number;
  /** The length, in characters, of the largest tool call's arguments: how big a plan was. */
  readonly largestToolArgsChars: number;
  /** OpenRouter's cost in US dollars, where the server gives one. */
  readonly costUsd: number | null;
  /** Set when the proxy refused to forward the call. */
  readonly refused: "cost-cap" | null;
};

const usageSchema = z
  .object({
    prompt_tokens: z.number().optional(),
    completion_tokens: z.number().optional(),
    completion_tokens_details: z.object({ reasoning_tokens: z.number().optional() }).nullish(),
    cost: z.number().optional(),
  })
  .nullish();

const toolCallSchema = z.object({
  index: z.number().optional(),
  function: z.object({ arguments: z.string().optional() }).optional(),
});

const choiceSchema = z.object({
  finish_reason: z.string().nullish(),
  delta: z.object({ tool_calls: z.array(toolCallSchema).nullish() }).nullish(),
  message: z.object({ tool_calls: z.array(toolCallSchema).nullish() }).nullish(),
});

const chunkSchema = z.object({ choices: z.array(choiceSchema).optional(), usage: usageSchema });

/** Adds up a call's numbers from its answer, streamed or not; it keeps no text. */
export class CallTally {
  #args = new Map<number, number>();
  #finish: string | null = null;
  #prompt: number | null = null;
  #completion: number | null = null;
  #reasoning: number | null = null;
  #cost: number | null = null;

  /** Takes one streamed chunk, or a whole answer, already parsed from JSON. */
  add(value: unknown): void {
    const parsed = chunkSchema.safeParse(value);
    if (!parsed.success) return;
    for (const choice of parsed.data.choices ?? []) {
      if (choice.finish_reason) this.#finish = choice.finish_reason;
      const calls = choice.delta?.tool_calls ?? choice.message?.tool_calls ?? [];
      calls.forEach((call, position) => {
        const index = call.index ?? position;
        const length = call.function?.arguments?.length ?? 0;
        this.#args.set(index, (this.#args.get(index) ?? 0) + length);
      });
    }
    const usage = parsed.data.usage;
    if (usage) {
      this.#prompt = usage.prompt_tokens ?? this.#prompt;
      this.#completion = usage.completion_tokens ?? this.#completion;
      this.#reasoning = usage.completion_tokens_details?.reasoning_tokens ?? this.#reasoning;
      this.#cost = usage.cost ?? this.#cost;
    }
  }

  /** Takes the `data:` lines of a stream's text, which may end part way through a line. */
  addStreamText(text: string): string {
    const lines = text.split("\n");
    const rest = lines.pop() ?? "";
    for (const line of lines) {
      const data = line.startsWith("data:") ? line.slice("data:".length).trim() : "";
      if (data === "" || data === "[DONE]") continue;
      try {
        this.add(JSON.parse(data));
      } catch {
        // A line that isn't JSON carries no numbers.
      }
    }
    return rest;
  }

  get numbers() {
    return {
      promptTokens: this.#prompt,
      completionTokens: this.#completion,
      reasoningTokens: this.#reasoning,
      finishReason: this.#finish,
      toolCalls: this.#args.size,
      largestToolArgsChars: Math.max(0, ...this.#args.values()),
      costUsd: this.#cost,
    };
  }
}

export type ProxyOptions = {
  /** The model server's base address, as a client would be given it, e.g. `http://mac:1234/v1`. */
  readonly upstream: string;
  /** Headers added to each forwarded request, e.g. OpenRouter's key; never recorded. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Ask the server for its cost in each answer's usage (OpenRouter). */
  readonly askCost?: boolean;
  /** Once the recorded cost reaches this many dollars, chat calls are refused. */
  readonly costCapUsd?: number;
  readonly record: (call: CallRecord) => void;
  readonly now?: () => number;
};

const read = (request: IncomingMessage) =>
  new Promise<Buffer>((resolve, reject) => {
    const parts: Buffer[] = [];
    request.on("data", (part: Buffer) => parts.push(part));
    request.on("end", () => resolve(Buffer.concat(parts)));
    request.on("error", reject);
  });

const bodySchema = z.object({ stream: z.boolean().optional(), max_tokens: z.number().optional() });

/** The path after the proxy's own `/v1`, so `/v1/chat/completions` reaches the upstream's. */
const suffixOf = (url: string) => url.replace(/^\/v1(?=\/|$)/, "");

/**
 * A proxy on 127.0.0.1 that forwards to `upstream`. Each `/chat/completions` call is recorded once
 * its answer has ended; the list of models passes through unrecorded, and nothing else is forwarded.
 */
export function createRecordingProxy(options: ProxyOptions): Server {
  const now = options.now ?? Date.now;
  let spent = 0;
  return createServer((request: IncomingMessage, response: ServerResponse) => {
    void (async () => {
      const started = now();
      const raw = await read(request);
      const suffix = suffixOf(request.url ?? "/");
      const isChat = request.method === "POST" && suffix.startsWith("/chat/completions");
      // Only what a model's client needs goes on, so a key the proxy adds reaches nothing else.
      if (!isChat && !(request.method === "GET" && suffix === "/models")) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(
          JSON.stringify({ error: { message: "Not a chat call or the list of models." } }),
        );
        return;
      }
      let body = raw;
      let stream = false;
      let maxTokens: number | null = null;
      if (isChat) {
        let json: unknown;
        try {
          json = JSON.parse(raw.toString("utf8"));
        } catch {
          json = undefined;
        }
        const fields = bodySchema.safeParse(json);
        stream = fields.success ? fields.data.stream === true : false;
        maxTokens = fields.success ? (fields.data.max_tokens ?? null) : null;
        if (options.askCost && typeof json === "object" && json !== null) {
          body = Buffer.from(JSON.stringify({ ...json, usage: { include: true } }));
        }
        if (options.costCapUsd !== undefined && spent >= options.costCapUsd) {
          response.writeHead(402, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: { message: "The run's cost cap is reached." } }));
          options.record({
            kind: "call",
            at: new Date(started).toISOString(),
            ms: 0,
            status: 402,
            stream,
            maxTokens,
            ...new CallTally().numbers,
            refused: "cost-cap",
          });
          return;
        }
      }
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(request.headers)) {
        if (typeof value === "string" && !["host", "content-length", "connection"].includes(name)) {
          headers[name] = value;
        }
      }
      const method = request.method ?? "GET";
      const answer = await fetch(`${options.upstream.replace(/\/$/, "")}${suffix}`, {
        method,
        headers: { ...headers, ...options.headers },
        ...(method === "GET" || method === "HEAD" ? {} : { body }),
      });
      response.writeHead(answer.status, {
        "content-type": answer.headers.get("content-type") ?? "application/json",
      });
      const tally = new CallTally();
      const decoder = new TextDecoder();
      let pending = "";
      let whole = "";
      if (answer.body) {
        for await (const part of answer.body) {
          response.write(part);
          if (!isChat) continue;
          const text = decoder.decode(part, { stream: true });
          if (stream) pending = tally.addStreamText(pending + text);
          else whole += text;
        }
      }
      response.end();
      if (!isChat) return;
      if (stream) tally.addStreamText(`${pending}\n`);
      else {
        try {
          tally.add(JSON.parse(whole));
        } catch {
          // An answer that isn't JSON carries no numbers.
        }
      }
      const numbers = tally.numbers;
      spent += numbers.costUsd ?? 0;
      options.record({
        kind: "call",
        at: new Date(started).toISOString(),
        ms: now() - started,
        status: answer.status,
        stream,
        maxTokens,
        ...numbers,
        refused: null,
      });
    })().catch(() => {
      if (!response.headersSent) response.writeHead(502, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "The model server couldn't be reached." } }));
    });
  });
}
