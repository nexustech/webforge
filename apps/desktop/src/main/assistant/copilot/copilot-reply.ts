import type { SessionEvent } from "@microsoft/copilot-sdk";
import { LOCAL_FIRST_MS } from "../assistant-providers.js";
import { type ChatToolCall, IDLE_MS } from "../chat-client.js";
import {
  openingOf,
  type ReplyOpening,
  type ReplyOutcome,
  type ReplyRequest,
  type ReplyRun,
  startReply,
} from "../reply-rules.js";
import { labelledSiteText } from "../site-text.js";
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
  const watch = createWatch(() => end(() => run.failed("offline")));
  const queue = createCallQueue(new Set(run.tools.map((tool) => tool.function.name)), signal);

  /** The model calls the runtime has begun, and those `run` has counted: it's asked before each. */
  let begun = 0;
  let counted = 1;
  /** Counts up to the model call `nth`: whether the reply goes on to it. */
  const goesOnTo = (nth: number): boolean => {
    while (counted < nth) {
      counted += 1;
      const now = run.starting();
      if (now === undefined) continue;
      end(() => now);
      return false;
    }
    return true;
  };

  /** What the rules make of the calls of model call `nth`, beside its `text`. */
  const turnOf = (nth: number, text: string, calls: readonly ChatToolCall[]): Turn => {
    const answer = run.answering(text, calls);
    return {
      answer: (call) =>
        watch.paused(async () => {
          const answered = await answer(call);
          const last = answered.status === "ended" ? answered.outcome : answered.ends;
          if (last !== undefined) end(() => last);
          // Not answered at the end, so the runtime makes no model call more.
          return answered.status === "ended" || last !== undefined ? undefined : answered.text;
        }),
      after: () => {
        if (!goesOnTo(nth + 1)) return Promise.resolve(undefined);
        return watch.paused(() => checked(run, end));
      },
    };
  };

  let answering = Promise.resolve();
  const onEvent = (event: SessionEvent, ours: () => Promise<boolean>) => {
    watch.heard(event);
    switch (event.type) {
      case "assistant.turn_start":
        begun += 1;
        goesOnTo(begun);
        return;
      case "assistant.message_delta":
        request.onText(event.data.deltaContent);
        return;
      case "assistant.message": {
        const { content, toolRequests: calls = [] } = event.data;
        if (calls.length === 0) return;
        const nth = begun;
        answering = answering
          .then(() => queue.take(calls, ours, (taken) => turnOf(nth, content, taken)))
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
    message: messageOf(opening),
    tools: run.tools,
    call: queue.call,
    signal,
    onEvent,
  });
  // The runtime answers a made-up name itself, so it may be done before the rules have had it.
  if (ended.status === "finished") await answering;
  end(() => outcomeOf(run, ended));
  watch.stop();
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

/** The one message a session is sent: the earlier turns go in it, labelled, as site text is. */
function messageOf({ earlier, message }: ReplyOpening): string {
  if (earlier.length === 0) return message;
  const turns = earlier.map((turn) => ({ person: turn.message, you: turn.reply }));
  return `The conversation so far, oldest first:\n${labelledSiteText({ turns })}\n\nThe person's message now:\n${message}`;
}

/**
 * Notices that nothing is arriving any more. A model may think for minutes before its first word
 * without a sign of it, so a model call has as long to start as a local model has; after that, as
 * long between events as any stream has (`IDLE_MS`). A tool call or a question to the person counts
 * against neither.
 */
function createWatch(late: () => void) {
  let limit = LOCAL_FIRST_MS;
  let paused = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const restart = () => {
    clearTimeout(timer);
    if (paused === 0 && !stopped) timer = setTimeout(late, limit);
  };
  restart();
  return {
    heard: ({ type }: Pick<SessionEvent, "type">) => {
      // A call that failed is made again.
      if (type === "assistant.turn_start" || type === "model.call_failure") limit = LOCAL_FIRST_MS;
      if (type === "assistant.streaming_delta" || type === "assistant.reasoning_delta") {
        limit = IDLE_MS;
      }
      restart();
    },
    paused: async <T>(work: () => Promise<T>): Promise<T> => {
      paused += 1;
      restart();
      try {
        return await work();
      } finally {
        paused -= 1;
        restart();
      }
    },
    stop: () => {
      stopped = true;
      restart();
    },
  };
}
