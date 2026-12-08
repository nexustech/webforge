// A proxy that sits between a model's client (the assistant, or `ai-briefs app`) and an
// OpenAI-style model server (LM Studio, Ollama, OpenRouter), passes everything through unchanged,
// and records each chat call's numbers: never a prompt, a reply, a tool's arguments or a site's
// text (CLAUDE.md: never log site content). For trial 5.63 (#2177).
// Imported as `@webforge/tools/lib/recording-proxy`.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";

/** One chat call's numbers, as the proxy records them. */
export type CallRecord = {
  readonly kind: "call";
  readonly at: string;
  readonly ms: number;
  readonly status: number;
  readonly stream: boolean;
  /** The `max_tokens` the call was sent with: the client's, at most {@link MAX_TOKENS_CEILING}. */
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
  /** The call failed part way, or the client gave up on it: it may still have been paid for. */
  readonly failed: boolean;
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

/** The most `max_tokens` a call is sent with; a call that names none is sent with this. */
export const MAX_TOKENS_CEILING = 32_768;

/**
 * A model's prices in US dollars, as OpenRouter's list of models gives them: a token of the prompt,
 * a token written, and a fee for each call.
 */
export type Price = {
  readonly promptUsdPerToken: number;
  readonly completionUsdPerToken: number;
  readonly requestUsd: number;
};

export type ProxyOptions = {
  /** The model server's base address, as a client would be given it, e.g. `http://mac:1234/v1`. */
  readonly upstream: string;
  /** Headers added to each forwarded request, e.g. OpenRouter's key; never recorded. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Ask the server for its cost in each answer's usage (OpenRouter). */
  readonly askCost?: boolean;
  /**
   * A cap on what the run may cost, in dollars: a call is refused unless what has been spent and
   * the most it could cost stay within it. Needs `price`.
   */
  readonly costCapUsd?: number;
  readonly price?: Price;
  /**
   * The model each chat call is sent to, whatever the client named: the one `price` is for. A
   * request's `models` (fallbacks) and `route` are taken out, so the server can't choose another.
   */
  readonly model?: string;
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

const bodySchema = z.object({
  stream: z.boolean().optional(),
  max_tokens: z.number().optional(),
  messages: z.array(z.unknown()).optional(),
});

/** The only requests forwarded, by method and exact path, and the upstream path each goes to. */
const ROUTES: Readonly<Record<string, { readonly method: string; readonly path: string }>> = {
  "/v1/chat/completions": { method: "POST", path: "/chat/completions" },
  "/chat/completions": { method: "POST", path: "/chat/completions" },
  "/v1/models": { method: "GET", path: "/models" },
  "/models": { method: "GET", path: "/models" },
};

/**
 * The client's headers that go on; the rest (cookies) stay here. The client's `authorization` goes
 * on only when the proxy adds none of its own: a local server that wants a key gets the client's,
 * and OpenRouter gets the key typed for the run, never the client's.
 */
const FORWARDED_HEADERS = ["content-type", "accept", "authorization"] as const;

/** Tokens counted for each message beyond its bytes: its role and the server's framing. */
const TOKENS_A_MESSAGE = 16;

/**
 * The most a call can cost: its per-call fee; its prompt, counted as a token for each byte of the
 * request (no tokenizer gives more tokens than bytes) and some for each message; and its whole
 * `max_tokens` written.
 */
export const worstCaseUsd = (
  price: Price,
  requestBytes: number,
  messages: number,
  maxTokens: number,
) =>
  price.requestUsd +
  (requestBytes + messages * TOKENS_A_MESSAGE) * price.promptUsdPerToken +
  maxTokens * price.completionUsdPerToken;

const refuse = (response: ServerResponse, status: number, message: string) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({ error: { message } }));
};

/**
 * A proxy on 127.0.0.1 that forwards a model's chat calls and its list of models to `upstream`,
 * and nothing else: not another path, not a request from a browser (one with an `Origin`), and not
 * one addressed to another host name (DNS rebinding). Each chat call is recorded once its answer
 * has ended, failed or been given up on, and the upstream call is cancelled when the client goes.
 */
export function createRecordingProxy(options: ProxyOptions): Server {
  if (options.costCapUsd !== undefined && options.price === undefined) {
    throw new Error("A cost cap needs the model's price.");
  }
  const now = options.now ?? Date.now;
  let spent = 0;
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    void (async () => {
      const started = now();
      const port = (server.address() as AddressInfo).port;
      if (request.headers.origin !== undefined) {
        refuse(response, 403, "A browser's request isn't forwarded.");
        return;
      }
      const host = request.headers.host ?? "";
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
        refuse(response, 403, "Only this computer's own address is answered.");
        return;
      }
      const route = ROUTES[request.url ?? ""];
      if (route === undefined || route.method !== request.method) {
        refuse(response, 404, "Not a chat call or the list of models.");
        return;
      }
      const isChat = route.method === "POST";
      const raw = await read(request);
      let body: Buffer | undefined;
      let stream = false;
      let maxTokens: number | null = null;
      let worst = 0;
      if (isChat) {
        let json: unknown;
        try {
          json = JSON.parse(raw.toString("utf8"));
        } catch {
          json = undefined;
        }
        if (typeof json !== "object" || json === null || Array.isArray(json)) {
          refuse(response, 400, "A chat call's body is a JSON object.");
          return;
        }
        const fields = bodySchema.safeParse(json);
        stream = fields.success ? fields.data.stream === true : false;
        const asked = fields.success ? fields.data.max_tokens : undefined;
        maxTokens = Math.min(asked ?? MAX_TOKENS_CEILING, MAX_TOKENS_CEILING);
        // One answer, bounded by max_tokens alone, from the model priced, chosen by nothing else.
        const {
          max_completion_tokens: _limit,
          models: _fallbacks,
          route: _route,
          ...rest
        } = json as Record<string, unknown>;
        body = Buffer.from(
          JSON.stringify({
            ...rest,
            ...(options.model === undefined ? {} : { model: options.model }),
            max_tokens: maxTokens,
            n: 1,
            ...(options.askCost ? { usage: { include: true } } : {}),
          }),
        );
        const messages = fields.success ? (fields.data.messages?.length ?? 0) : 0;
        worst = options.price ? worstCaseUsd(options.price, body.length, messages, maxTokens) : 0;
        if (options.costCapUsd !== undefined && spent + worst > options.costCapUsd) {
          refuse(response, 402, "This call could take the run past its cost cap.");
          options.record({
            kind: "call",
            at: new Date(started).toISOString(),
            ms: 0,
            status: 402,
            stream,
            maxTokens,
            ...new CallTally().numbers,
            refused: "cost-cap",
            failed: false,
          });
          return;
        }
        // Held until the call ends, so calls sent at the same time can't all pass the cap.
        spent += worst;
      }
      const headers: Record<string, string> = {};
      for (const name of FORWARDED_HEADERS) {
        const value = request.headers[name];
        if (typeof value === "string") headers[name] = value;
      }
      const cancel = new AbortController();
      response.on("close", () => {
        if (!response.writableFinished) cancel.abort();
      });
      const tally = new CallTally();
      let status = 502;
      let failed = false;
      try {
        const answer = await fetch(`${options.upstream.replace(/\/$/, "")}${route.path}`, {
          method: route.method,
          headers: { ...headers, ...options.headers },
          signal: cancel.signal,
          ...(body === undefined ? {} : { body }),
        });
        status = answer.status;
        response.writeHead(answer.status, {
          "content-type": answer.headers.get("content-type") ?? "application/json",
        });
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
        if (stream) tally.addStreamText(`${pending}\n`);
        else if (isChat) {
          try {
            tally.add(JSON.parse(whole));
          } catch {
            // An answer that isn't JSON carries no numbers.
          }
        }
      } catch {
        failed = true;
        if (!response.headersSent) {
          refuse(response, 502, "The model server couldn't be reached.");
        } else {
          response.end();
        }
      }
      if (!isChat) return;
      const numbers = tally.numbers;
      // The reported cost in place of the most held; what wasn't reported stays at its most, as it
      // may still have been paid for.
      spent += (numbers.costUsd ?? worst) - worst;
      options.record({
        kind: "call",
        at: new Date(started).toISOString(),
        ms: now() - started,
        status,
        stream,
        maxTokens,
        ...numbers,
        refused: null,
        failed,
      });
    })().catch(() => {
      // The request couldn't be read: the client went before it had sent it.
      if (!response.headersSent) refuse(response, 400, "The request couldn't be read.");
      else response.end();
    });
  });
  return server;
}
