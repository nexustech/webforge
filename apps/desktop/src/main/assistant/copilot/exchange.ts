import type { CopilotSession, SessionEvent } from "@microsoft/copilot-sdk";
import type { AssistantErrorCode } from "../../../shared/ipc/assistant.js";
import { begin, type CopilotUse } from "./begin.js";
import { exited, type Failure, failureOf, modelGone, notOpened, notOurs } from "./failures.js";
import type { RuntimeHold } from "./runtime.js";
import {
  closeSession,
  offersOnly,
  openSession,
  type SessionAsk,
  sessionOptions,
} from "./session.js";
import { errorOf } from "./token-source.js";
import { createWatch } from "./watch.js";
import { createWholeAnswer } from "./whole-answer.js";

/**
 * One message to Copilot and all that comes of it, a reply's or a draft's (6.37c): the runtime held
 * and a session opened, its events passed on, and how it ended. The first end wins: nothing is
 * passed on after it, and nobody waits for the runtime, which closes the session behind it.
 *
 * It watches for what isn't ours all the way through (the third layer of `session.ts`).
 */

/** How the exchange ended. */
export type ExchangeEnd =
  /** The model has said all it had to. */
  | { readonly status: "finished" }
  /** Its `signal` aborted. */
  | { readonly status: "stopped" }
  /**
   * The model wrote more than one message may be, or than its own limit: `writing` names the tools
   * it was calling as it was cut.
   */
  | { readonly status: "too-long"; readonly writing: readonly string[] }
  | { readonly status: "model-call-cap" }
  | { readonly status: "failed"; readonly error: AssistantErrorCode };

export type ExchangeAsk = Pick<SessionAsk, "model" | "system" | "message" | "tools" | "call"> & {
  readonly signal: AbortSignal;
  /** The most one message may be, in tokens: read as it's written, as a reply's may change. */
  readonly maxTokens: () => number;
  /** How long all of it may take. Without one, it's given up once nothing arrives (`watch.ts`). */
  readonly totalMs?: number;
  /** The model's words as they come: whole, for a message that didn't come in pieces. */
  readonly onText: (text: string) => void;
  /**
   * Hears each event but the one that ends it, a model call's answer as one message however many
   * it came in. `ours` gives whether all it was offered is still ours: before any call of the
   * model's is answered, as a name that isn't ours has the list read again. False once the exchange
   * has ended early.
   */
  readonly onEvent: (event: SessionEvent, ours: () => Promise<boolean>) => void;
};

/**
 * How much of a message goes for one token, in characters: Copilot's models take no limit in
 * tokens, so a message is held to its limit as text. English has about four to a token.
 */
const CHARS_PER_TOKEN = 4;

/**
 * How long the SDK waits for the model's last word: far past any reply, a question's wait included.
 * A reply has its own limits; the SDK's default would end it after a minute.
 */
const LONGEST_MS = 24 * 3_600_000;

/** Runs one exchange. Never rejects. */
export function exchange(copilot: CopilotUse, ask: ExchangeAsk): Promise<ExchangeEnd> {
  const { promise: ended, resolve } = Promise.withResolvers<ExchangeEnd>();
  let over = false;
  /** Nothing more is passed on. */
  const finish = () => {
    over = true;
    watch.stop();
  };
  const end = (how: ExchangeEnd) => {
    finish();
    resolve(how);
  };

  /** The token the runtime was last given. */
  let given = "";
  const fail = (failure: Failure) => {
    if (typeof failure === "string") return end({ status: "failed", error: failure });
    // Stop doesn't wait for GitHub to say what was wrong: the first to resolve it wins.
    finish();
    copilot.tokens.refused(given, failure.ask).then(
      (status) => resolve({ status: "failed", error: errorOf(status) }),
      () => resolve({ status: "failed", error: "failed" }),
    );
  };
  const watch = createWatch(() => fail("offline"), ask.totalMs);
  const stop = () => end({ status: "stopped" });
  if (ask.signal.aborted) stop();
  else ask.signal.addEventListener("abort", stop, { once: true });

  const names = new Set(ask.tools.map((tool) => tool.function.name));
  let session: CopilotSession | undefined;
  /** Whether our system text has gone: once, and no other. */
  let told = false;
  /** The name of each call the model made, by its id. */
  const called = new Map<string, string>();
  let ours = Promise.resolve(true);

  /**
   * The runtime stopped answering, or refused: `why`, unless the sign-in or the consent has gone,
   * which stops it and is no fault.
   */
  const gone = async (why: () => Failure) => {
    const now = await copilot.tokens.token();
    if (!over) fail(now.status === "ok" ? why() : errorOf(now.status));
  };

  /** Calls the model made: one we didn't offer is a name it made up, or a tool that isn't ours. */
  const look = (calls: readonly { readonly toolCallId: string; readonly name: string }[]) => {
    const unseen = calls.filter(({ toolCallId, name }) => called.get(toolCallId) !== name);
    for (const { toolCallId, name } of unseen) called.set(toolCallId, name);
    if (unseen.every(({ name }) => names.has(name))) return;
    ours = ours.then(async (still) => {
      if (!still || session === undefined) return false;
      try {
        if (await offersOnly(session, ask.tools)) return true;
        if (!over) fail(notOurs("list"));
      } catch {
        // It couldn't say: no call is answered then either.
        await gone(exited).catch(() => fail("failed"));
      }
      return false;
    });
  };
  /** The runtime may be done, by itself, before its list was read again: that's waited for. */
  const stillOurs = () =>
    Promise.race([ours, ended.then(({ status }) => status === "finished" && ours)]);

  /** How much of its message under way the model has written. */
  let written = 0;
  /** The tools whose calls the model call under way has begun to write. */
  const writing = new Set<string>();
  /** The messages of the model call under way that came in pieces: an answer may be several. */
  const inPieces = new Set<string>();
  const say = (text: string) => {
    if (text === "") return;
    written += text.length;
    ask.onText(text);
    if (written > ask.maxTokens() * CHARS_PER_TOKEN) end({ status: "too-long", writing: [] });
  };

  /** What `event` says of the exchange itself. */
  const heed = (event: SessionEvent) => {
    switch (event.type) {
      case "system.message":
        if (told || event.data.content !== ask.system) fail(notOurs("text"));
        told = true;
        return;
      case "assistant.turn_start":
        written = 0;
        inPieces.clear();
        writing.clear();
        // A model may give an id to another call later, or to two of one message.
        called.clear();
        return;
      case "assistant.message_delta":
        inPieces.add(event.data.messageId);
        say(event.data.deltaContent);
        return;
      case "assistant.tool_call_delta":
        if (event.data.toolName !== undefined) writing.add(event.data.toolName);
        return;
      case "assistant.message":
        look(event.data.toolRequests ?? []);
        // An answer that wasn't streamed comes whole.
        if (!inPieces.has(event.data.messageId)) say(event.data.content);
        return;
      case "assistant.usage":
        // The model's own limit: the runtime would ask it to go on.
        if (event.data.finishReason === "length") {
          end({ status: "too-long", writing: [...writing] });
        }
        return;
      case "tool.execution_start":
        look([{ toolCallId: event.data.toolCallId, name: event.data.toolName }]);
        return;
      case "tool.execution_complete":
        // One that isn't ours answers that there's no such tool.
        if (event.data.success && !names.has(called.get(event.data.toolCallId) ?? "")) {
          fail(notOurs("call"));
        }
        return;
      case "model.call_failure":
        // The runtime would wait and try again, several times over.
        if (event.data.statusCode === 429) fail("rate-limited");
        // Said here only: the error that ends the session has no such code.
        else if (modelGone(event.data.errorCode)) fail("model-unavailable");
        // Cut part way through its words, which the runtime would ask for again from the first.
        else if (written > 0) fail("offline");
        return;
      case "session.error": {
        const failure = failureOf(event.data);
        if (failure === "model-call-cap") end({ status: failure });
        else fail(failure);
        return;
      }
    }
  };

  const answer = createWholeAnswer();
  const hear = (event: SessionEvent) => {
    if (over) return;
    watch.heard(event);
    heed(event);
    if (over) return;
    for (const each of answer.take(event)) ask.onEvent(each, stillOurs);
  };

  const talk = async (held: RuntimeHold) => {
    const options = sessionOptions(held.folder, {
      ...ask,
      call: async (call) => {
        await answer.known();
        return watch.during(ask.call(call));
      },
      token: async () => {
        const now = await copilot.tokens.token();
        if (now.status === "ok") given = now.token;
        return now;
      },
      onEvent: hear,
    });
    const opened = await openSession(held, options, ask.tools).catch(() => undefined);
    if (opened === undefined) {
      if (!over) await gone(notOpened);
      return;
    }
    if (opened === "not-ours") {
      if (!over) fail(notOurs("list"));
      return;
    }
    session = opened;
    try {
      if (over) return;
      await Promise.race([opened.sendAndWait({ prompt: ask.message }, LONGEST_MS), ended]);
      if (!over) end({ status: "finished" });
    } catch {
      // Nothing but this says that it ended: an error of the session's came as an event before.
      if (!over) await gone(exited);
    } finally {
      await closeSession(opened);
    }
  };

  const run = async () => {
    if (over) return;
    const begun = await begin({
      ...copilot,
      // Stopped while its token was fetched: nothing is started for it.
      hold: async () => (over ? { status: "stopped" } : copilot.hold()),
    });
    if (begun.status !== "held") return fail(begun.status);
    given = begun.token;
    try {
      if (!over) await talk(begun.held);
    } finally {
      begun.held.release();
    }
  };
  run().catch(() => {
    if (!over) fail("failed");
  });
  return ended;
}
