import { createServer, type IncomingHttpHeaders, type Server } from "node:http";

// A stand-in for a model on this computer (#2657, 6.37c), at @webforge/test-utils/model-server: an
// OpenAI-style server as LM Studio's is, which the app reaches by the assistant's own setting for
// one, and Copilot's runtime as an own-key provider, so nothing in either is there for tests. It
// lists one model, and answers every message with the same words, streamed, never a tool call,
// unless a test gives it answers of its own. It keeps what it was sent, for a test to read. Asked
// through OpenAI's Responses API, it answers with the same words and calls in that form.

/** The only model it has. */
export const STAND_IN_MODEL = "stand-in-model";

/** What it answers every message with, unless told otherwise. */
export const MODEL_REPLY =
  "I can help with that. Tell me which page you'd like to start with, and what it should say.";

/** One answer of the model's: words, tool calls, or both. */
export type ModelAnswer = {
  readonly text?: string;
  readonly calls?: readonly { readonly name: string; readonly input?: unknown }[];
  /** Why it stopped, where that isn't its words' or its calls' end; null for one left unfinished. */
  readonly finish?: string | null;
  /** What it cost, in US dollars, as OpenRouter says it: none by default, as a local model's. */
  readonly costUsd?: number;
};

/** The server's refusal, by its HTTP status (401: the key isn't accepted), in place of an answer. */
type ModelRefusal = { readonly refused: number };

/**
 * An answer made from the message asked: of as many texts as it wants, say, or one that waits, for a
 * test to see what shows meanwhile.
 */
type AnswerTo = (body: unknown) => ModelAnswer | ModelRefusal | Promise<ModelAnswer | ModelRefusal>;

/**
 * An answer through the Responses API: its thoughts, words and calls in the order the model gave
 * them, each an item of its own there.
 */
type ModelItem =
  | { readonly thought: string }
  | { readonly text: string }
  | { readonly call: string; readonly input?: unknown };

/** A request for an answer, as it came. */
type ModelRequest = { readonly headers: IncomingHttpHeaders; readonly body: unknown };

/** The stand-in, running. */
export type ModelServer = {
  /** Its address up to `/v1`, as the assistant's LM Studio setting takes it. */
  readonly baseUrl: string;
  /** Every message it has answered, oldest first. */
  readonly requests: readonly ModelRequest[];
  close(): Promise<void>;
};

export type ModelServerOptions = {
  /**
   * Has the server listen on a free port of 127.0.0.1, and gives the port: `listenOnUsablePort` of
   * `@webforge/publish/ports`, which this can't import, as publishing's own tests use this package.
   */
  readonly listen: (server: Server, host: string) => Promise<number>;
  /** Its answers, one after another: once they've run out, {@link MODEL_REPLY}. */
  readonly answers?: readonly (ModelAnswer | ModelRefusal | AnswerTo)[];
  /** Its answers to those who ask through the Responses API, as {@link answers} are given. */
  readonly items?: readonly (readonly ModelItem[])[];
};

/** An answer as an OpenAI-style server streams it. */
export function streamedAnswer(
  id: number,
  { text, calls = [], finish, costUsd }: ModelAnswer,
): string {
  const chunk = (delta: object, reason: string | null, more = {}) =>
    `data: ${JSON.stringify({
      id: `answer-${id}`,
      object: "chat.completion.chunk",
      created: 1,
      model: STAND_IN_MODEL,
      choices: [{ index: 0, delta, finish_reason: reason }],
      ...more,
    })}\n\n`;
  const toolCalls = calls.map(({ name, input = {} }, index) => ({
    index,
    id: `call-${id}-${index}`,
    type: "function",
    function: { name, arguments: JSON.stringify(input) },
  }));
  return [
    text === undefined ? "" : chunk({ role: "assistant", content: text }, null),
    toolCalls.length === 0 ? "" : chunk({ role: "assistant", tool_calls: toolCalls }, null),
    ...(finish === null
      ? []
      : [
          chunk(
            {},
            finish ?? (toolCalls.length === 0 ? "stop" : "tool_calls"),
            costUsd === undefined ? {} : { usage: { cost: costUsd } },
          ),
          "data: [DONE]\n\n",
        ]),
  ].join("");
}

/** An answer as OpenAI's Responses API streams it. */
function streamedItems(id: number, items: readonly ModelItem[]): string {
  const response = { id: `answer-${id}`, object: "response", model: STAND_IN_MODEL };
  const output = items.map((item, index) => {
    const own = { id: `item-${id}-${index}`, status: "completed" };
    if ("thought" in item) {
      const summary = [{ type: "summary_text", text: item.thought }];
      return { ...own, type: "reasoning", summary, encrypted_content: "made-up" };
    }
    if ("text" in item) {
      const content = [{ type: "output_text", text: item.text, annotations: [] }];
      return { ...own, type: "message", role: "assistant", content };
    }
    return {
      ...{ ...own, type: "function_call", call_id: `call-${id}-${index}`, name: item.call },
      arguments: JSON.stringify(item.input ?? {}),
    };
  });
  const events = [
    { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
    ...items.flatMap((item, output_index) => {
      const done = output[output_index];
      const at = { item_id: done?.id, output_index };
      return [
        { type: "response.output_item.added", output_index, item: done },
        ...("text" in item
          ? [{ type: "response.output_text.delta", ...at, content_index: 0, delta: item.text }]
          : []),
        { type: "response.output_item.done", output_index, item: done },
      ];
    }),
    { type: "response.completed", response: { ...response, status: "completed", output } },
  ];
  return events
    .map(
      (event, sequence_number) =>
        `event: ${event.type}\ndata: ${JSON.stringify({ ...event, sequence_number })}\n\n`,
    )
    .join("");
}

/** Starts it. */
export async function startModelServer({
  listen,
  answers = [],
  items = [],
}: ModelServerOptions): Promise<ModelServer> {
  const requests: ModelRequest[] = [];
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    if (request.method === "GET" && request.url === "/v1/models") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ data: [{ id: STAND_IN_MODEL }] }));
      return;
    }
    const asItems = request.url === "/v1/responses";
    if (request.method === "POST" && (asItems || request.url === "/v1/chat/completions")) {
      const body: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
      const nth = requests.push({ headers: request.headers, body });
      if (asItems) {
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.end(streamedItems(nth, items[nth - 1] ?? [{ text: MODEL_REPLY }]));
        return;
      }
      const given = answers[nth - 1] ?? { text: MODEL_REPLY };
      const answer = typeof given === "function" ? await given(body) : given;
      if ("refused" in answer) {
        response.writeHead(answer.refused);
        response.end();
        return;
      }
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.end(streamedAnswer(nth, answer));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const port = await listen(server, "127.0.0.1");
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        // The app keeps its connection open for a next request, which `close` would wait for.
        server.closeAllConnections();
      }),
  };
}
