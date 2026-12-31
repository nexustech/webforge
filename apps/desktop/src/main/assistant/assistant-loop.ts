import { checkMessages } from "./assistant-check.js";
import {
  type ChatEndpoint,
  type ChatMessage,
  type ChatResult,
  IDLE_MS,
  streamChatWithin,
} from "./chat-client.js";
import { countCut } from "./cut-cost.js";
import {
  openingOf,
  REPLY_CAPS,
  type ReplyOutcome,
  type ReplyRequest,
  startReply,
} from "./reply-rules.js";

/**
 * One reply over HTTP (6.9b, ADR 0026 §1, §5): model calls to an OpenAI-compatible endpoint, each
 * streamed, and the tool calls they ask for, one at a time, until the model answers without one or
 * a cap ends the reply. What becomes of each call is `reply-rules.ts`'s. Loaded with the first
 * reply, never at start-up (#892): the rules bring the commands package.
 */

export type ReplyOptions = ReplyRequest & {
  readonly fetchFn: typeof fetch;
  readonly endpoint: ChatEndpoint;
  readonly model: string;
  readonly idleMs?: number;
};

/** The messages a reply starts from: the system text, the earlier turns, and this message. */
function openingMessages(options: ReplyOptions): ChatMessage[] {
  const { system, earlier, message } = openingOf(options);
  return [
    { role: "system", content: system },
    ...earlier.flatMap((turn): ChatMessage[] => [
      { role: "user", content: turn.message },
      { role: "assistant", content: turn.reply },
    ]),
    { role: "user", content: message },
  ];
}

/** The statuses a server refuses a request with for what it asks: too long an answer, among others. */
const REFUSED_FOR_LENGTH: readonly number[] = [400, 402, 422];

/** Whether `result` may be the server's refusal of how long an answer it was asked for. */
const refusesLength = (result: ChatResult) =>
  result.status === "failed" &&
  result.cut === undefined &&
  REFUSED_FOR_LENGTH.includes(result.httpStatus ?? 0);

/** Runs one reply to `options.message` (see the top of this file). Never throws. */
export async function runReply(options: ReplyOptions): Promise<ReplyOutcome> {
  const { signal } = options;
  const started = await startReply(options);
  if (started.status === "ended") return started.outcome;
  const { run } = started;
  const messages = openingMessages(options);
  /** The most this model takes, once it has refused more. */
  let most = Number.POSITIVE_INFINITY;
  for (let call = 1; ; call++) {
    const over = run.starting();
    if (over !== undefined) return over;
    // The last call's changes checked before the model writes again, its closing message too.
    const checked = await run.check();
    if (checked?.status === "ended") return checked.outcome;
    if (checked !== undefined) messages.push(...checkMessages(`site-check-${call}`, checked.text));

    // A stalled stream ends the call, as Stop does, but as `offline`. A server may have longer to
    // send its first chunk: one on the local network reads the prompt first (#2650).
    const asking = (maxTokens: number) =>
      streamChatWithin(
        options.fetchFn,
        options.endpoint,
        { model: options.model, messages, tools: run.tools, maxTokens, signal },
        options.onText,
        { idleMs: options.idleMs ?? IDLE_MS },
      );
    const maxTokens = Math.min(run.maxTokens(), most);
    let result = await asking(maxTokens);
    // A model that may write no more than usual, or a key with credit for no more: asked again, once.
    if (maxTokens > REPLY_CAPS.maxTokens && refusesLength(result)) {
      most = REPLY_CAPS.maxTokens;
      result = await asking(most);
    }
    if (result.status !== "done") {
      // Cut part-way, the call may be billed all the same: counted in the background, so Stop
      // doesn't wait (#2670). The reply's own cost is its finished calls'.
      const { fetchFn, endpoint } = options;
      void countCut(result, {
        fetchFn,
        endpoint,
        addCost: async (usd) => {
          await options.addCost(usd);
          await options.counted();
        },
      });
      if (result.status === "aborted") {
        return signal.aborted ? run.done("stopped") : run.failed("offline");
      }
      return run.failed(result.error);
    }

    // The call is billed whatever comes of it (§5).
    await run.spent(result.usage.costUsd);
    if (result.finish === "length") {
      return run.tooLong(result.toolCalls.map((asked) => asked.function.name));
    }
    if (result.toolCalls.length === 0) return run.done("end");

    messages.push({
      role: "assistant",
      content: result.text || null,
      tool_calls: result.toolCalls,
    });
    const answer = run.answering(result.text, result.toolCalls);
    for (const asked of result.toolCalls) {
      const answered = await answer(asked);
      if (answered.status === "ended") return answered.outcome;
      if (answered.ends !== undefined) return answered.ends;
      messages.push({ role: "tool", tool_call_id: asked.id, content: answered.text });
    }
  }
}
