import type { SessionEvent } from "@microsoft/copilot-sdk";
import type { ChatToolCall } from "../chat-client.js";
import {
  asOneMessage,
  openingOf,
  REPLY_CAPS,
  type ReplyOutcome,
  type ReplyRequest,
  type ReplyRun,
  startReply,
} from "../reply-rules.js";
import type { CopilotUse } from "./begin.js";
import { createCallQueue, type Turn } from "./call-queue.js";
import { type ExchangeEnd, exchange } from "./exchange.js";

/**
 * One reply through Copilot (6.37c, ADR 0030). The runtime makes the model calls by itself and says
 * what happens in events; what becomes of each tool call is `reply-rules.ts`'s, as over HTTP
 * (`assistant-loop.ts`). Loaded with the first reply, never at start-up (#892).
 */

/** Runs one reply with `model`. Never throws. */
export async function copilotReply(
  copilot: CopilotUse,
  model: string,
  request: ReplyRequest,
): Promise<ReplyOutcome> {
  /** Aborts at the reply's end, however it came: a question still asked of the person ends too. */
  const over = new AbortController();
  const signal = AbortSignal.any([request.signal, over.signal]);
  const started = await startReply({ ...request, signal });
  if (started.status === "ended") return started.outcome;
  const { run } = started;
  const never = run.starting();
  if (never !== undefined) return never;

  let outcome: (() => ReplyOutcome) | undefined;
  /** Ends the reply, if nothing has: `how` is read once any call under way is done, its step kept. */
  const end = (how: () => ReplyOutcome) => {
    outcome ??= how;
    over.abort();
  };
  const queue = createCallQueue(new Set(run.tools.map((tool) => tool.function.name)), signal);

  /** The model calls the runtime has begun, and those `run` has counted: it's asked before each. */
  let begun = 0;
  let counted = 1;
  /** Counts the model call `nth`, if it isn't yet: whether the reply goes on to it. */
  const goesOnTo = (nth: number): boolean => {
    if (counted >= nth) return true;
    counted = nth;
    const now = run.starting();
    if (now !== undefined) end(() => now);
    return now === undefined;
  };

  /** What the rules make of the calls of model call `nth`, beside its `text`. */
  const turnOf = (
    nth: number,
    text: string,
    calls: readonly ChatToolCall[],
    ours: () => Promise<boolean>,
  ): Turn => {
    const answer = run.answering(text, calls);
    return {
      answer: async (call) => {
        if (!(await ours()) || signal.aborted) return undefined;
        const answered = await answer(call);
        const last = answered.status === "ended" ? answered.outcome : answered.ends;
        if (last !== undefined) end(() => last);
        // Not answered at the end, so the runtime makes no model call more.
        return answered.status === "ended" || last !== undefined ? undefined : answered.text;
      },
      after: async () => (goesOnTo(nth + 1) ? checked(run, end) : undefined),
    };
  };

  /** The latest model call's turn: the queue has done those before it by its end. */
  let answering = Promise.resolve();
  const onEvent = (event: SessionEvent, ours: () => Promise<boolean>) => {
    switch (event.type) {
      case "assistant.turn_start":
        begun += 1;
        goesOnTo(begun);
        return;
      case "assistant.message": {
        const { content, toolRequests: calls = [] } = event.data;
        if (calls.length === 0) return;
        const nth = begun;
        answering = queue
          .take(calls, (taken) => turnOf(nth, content, taken, ours))
          .catch(() => end(() => run.failed("failed")));
        return;
      }
      case "tool.execution_complete":
        queue.finished(event.data.toolCallId);
        return;
    }
  };

  const opening = openingOf(request);
  const ended = await exchange(copilot, {
    model,
    system: opening.system,
    message: asOneMessage(opening),
    tools: run.tools,
    call: queue.call,
    signal,
    maxTokens: REPLY_CAPS.maxTokens,
    onText: request.onText,
    onEvent,
  });
  // The runtime answers a made-up name itself, so it may be done before the rules have had it.
  if (ended.status === "finished") await answering;
  end(() => outcomeOf(run, ended));
  await answering;
  return outcome?.() ?? run.failed("failed");
}

/** Site Check on what changed, for the model to have before it writes again (5.18). */
async function checked(run: ReplyRun, end: (how: () => ReplyOutcome) => void) {
  const check = await run.check();
  if (check?.status !== "ended") return check === undefined ? {} : { text: check.text };
  end(() => check.outcome);
  return undefined;
}

function outcomeOf(run: ReplyRun, ended: ExchangeEnd): ReplyOutcome {
  switch (ended.status) {
    case "finished":
      return run.done("end");
    case "stopped":
      return run.done("stopped");
    case "too-long":
      return run.done("max-tokens");
    case "model-call-cap":
      return run.done("model-call-cap");
    case "failed":
      return run.failed(ended.error);
  }
}
