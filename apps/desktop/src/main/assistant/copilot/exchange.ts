import type { CopilotSession, SessionEvent } from "@microsoft/copilot-sdk";
import type { AssistantErrorCode } from "../../../shared/ipc/assistant.js";
import { begin, type CopilotUse } from "./begin.js";
import { exited, type Failure, failureOf, notOpened, notOurs } from "./failures.js";
import type { RuntimeHold } from "./runtime.js";
import {
  closeSession,
  offersOnly,
  openSession,
  type SessionAsk,
  sessionOptions,
} from "./session.js";
import { errorOf } from "./token-source.js";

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
  /** The model wrote more than one message may be, or than its own limit. */
  | { readonly status: "too-long" }
  | { readonly status: "model-call-cap" }
  | { readonly status: "failed"; readonly error: AssistantErrorCode };

export type ExchangeAsk = Pick<SessionAsk, "model" | "system" | "message" | "tools" | "call"> & {
  readonly signal: AbortSignal;
  /** The model's words as they come: whole, for a message that didn't come in pieces. */
  readonly onText: (text: string) => void;
  /**
   * Hears each event. `ours` gives whether all it was offered is still ours: before any call of the
   * model's is answered, as a name that isn't ours has the list read again.
   */
  readonly onEvent: (event: SessionEvent, ours: () => Promise<boolean>) => void;
};

/**
 * The longest message the model may write, in characters: Copilot's models take no limit in tokens,
 * so this is `REPLY_CAPS.maxTokens` as text.
 */
const MESSAGE_MAX = 16_000;

/**
 * How long the SDK waits for the model's last word: far past any reply, a question's wait included.
 * A reply has its own limits; the SDK's default would end it after a minute.
 */
const LONGEST_MS = 24 * 3_600_000;

/** Runs one exchange. Never rejects. */
export function exchange(copilot: CopilotUse, ask: ExchangeAsk): Promise<ExchangeEnd> {
  const { signal } = ask;
  const { promise: own, resolve } = Promise.withResolvers<ExchangeEnd>();
  const stopped = new Promise<ExchangeEnd>((stop) => {
    const now = () => stop({ status: "stopped" });
    if (signal.aborted) now();
    else signal.addEventListener("abort", now, { once: true });
  });
  /** Stop doesn't wait for GitHub to say what was wrong, either. */
  const ended = Promise.race([own, stopped]);
  let over = false;
  const isOver = () => over || signal.aborted;
  const end = (how: ExchangeEnd | Promise<ExchangeEnd>) => {
    over = true;
    resolve(how);
  };

  /** The token the runtime was last given. */
  let given = "";
  const fail = (failure: Failure) => {
    if (typeof failure === "string") return end({ status: "failed", error: failure });
    end(
      copilot.tokens
        .refused(given, failure.ask)
        .then((status) => ({ status: "failed", error: errorOf(status) }) as const),
    );
  };

  const names = new Set(ask.tools.map((tool) => tool.function.name));
  let session: CopilotSession | undefined;
  /** Whether our system text has gone: once, and no other. */
  let told = false;
  /** The name of each call the model made, by its id. */
  const called = new Map<string, string>();
  let ours = Promise.resolve(true);

  /** A call to `name`: one we didn't offer is a name the model made up, or a tool that isn't ours. */
  const look = (id: string, name: string) => {
    if (called.get(id) === name) return;
    called.set(id, name);
    if (names.has(name)) return;
    ours = ours.then(
      async (still) => still && session !== undefined && (await offersOnly(session, ask.tools)),
    );
    void ours.then((still) => {
      if (!still && !isOver()) fail(notOurs("list"));
    });
  };

  /** How much of its message under way the model has written. */
  let written = 0;

  /** What `event` says of the exchange itself. */
  const heed = (event: SessionEvent) => {
    switch (event.type) {
      case "system.message":
        if (told || event.data.content !== ask.system) fail(notOurs("text"));
        told = true;
        return;
      case "assistant.message":
        for (const { toolCallId, name } of event.data.toolRequests ?? []) look(toolCallId, name);
        return;
      case "tool.execution_start":
        look(event.data.toolCallId, event.data.toolName);
        return;
      case "tool.execution_complete":
        // One that isn't ours answers that there's no such tool.
        if (event.data.success && !names.has(called.get(event.data.toolCallId) ?? "")) {
          fail(notOurs("call"));
        }
        // A model may give the id to another call later.
        called.delete(event.data.toolCallId);
        return;
      case "model.call_failure":
        // The runtime would wait and try again, several times over.
        if (event.data.statusCode === 429) fail("rate-limited");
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

  /** The last message to come in pieces. */
  let inPieces = "";
  const say = (text: string) => {
    if (text === "") return;
    written += text.length;
    ask.onText(text);
  };
  /** Passes on what `event` holds of the model's words. */
  const read = (event: SessionEvent) => {
    if (event.type === "assistant.turn_start") written = 0;
    if (event.type === "assistant.message_delta") {
      inPieces = event.data.messageId;
      say(event.data.deltaContent);
    }
    // An answer that wasn't streamed comes whole.
    if (event.type === "assistant.message" && event.data.messageId !== inPieces) {
      say(event.data.content);
    }
  };
  /** Ends a message that's longer than it may be. */
  const measure = (event: SessionEvent) => {
    // The model's own limit: the runtime would ask it to go on.
    const cut = event.type === "assistant.usage" && event.data.finishReason === "length";
    if (cut || written > MESSAGE_MAX) end({ status: "too-long" });
  };

  const hear = (event: SessionEvent) => {
    if (isOver()) return;
    heed(event);
    if (isOver()) return;
    read(event);
    ask.onEvent(event, () => ours);
    measure(event);
  };

  const talk = async (held: RuntimeHold) => {
    const options = sessionOptions(held.folder, {
      ...ask,
      token: async () => {
        const now = await copilot.tokens.token();
        if (now.status === "ok") given = now.token;
        return now;
      },
      onEvent: hear,
    });
    const opened = await openSession(held, options, ask.tools).catch(() => undefined);
    if (opened === undefined) {
      if (!isOver()) fail(notOpened());
      return;
    }
    if (opened === "not-ours") {
      if (!isOver()) fail(notOurs("list"));
      return;
    }
    session = opened;
    try {
      if (isOver()) return;
      await Promise.race([opened.sendAndWait({ prompt: ask.message }, LONGEST_MS), ended]);
      if (!isOver()) end({ status: "finished" });
    } catch {
      // Nothing but this says that it ended: an error of the session's came as an event before.
      const now = await copilot.tokens.token();
      // A sign-out or a turn-off stops it, and is no crash.
      if (!isOver()) fail(now.status === "ok" ? exited() : errorOf(now.status));
    } finally {
      await closeSession(opened);
    }
  };

  const run = async () => {
    const begun = await begin(copilot);
    if (begun.status !== "held") return fail(begun.status);
    given = begun.token;
    try {
      if (!isOver()) await talk(begun.held);
    } finally {
      begun.held.release();
    }
  };
  run().catch(() => fail("failed"));
  return ended.catch(() => ({ status: "failed", error: "failed" }));
}
