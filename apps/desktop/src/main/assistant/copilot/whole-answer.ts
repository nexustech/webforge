import type { SessionEvent } from "@microsoft/copilot-sdk";

/**
 * A model call's answer put back together (6.37c). For a model asked through OpenAI's Responses API,
 * the runtime gives each text and each tool call a message of its own (`chunkIndex` of
 * `chunkCount`), and starts a call before it has given the messages after it. The reply's rules go
 * by all a model call asked for, beside all its words: a call after a question isn't run, and
 * suggestions beside last words end the reply. So they're given one message, as over HTTP.
 */

type Message = Extract<SessionEvent, { type: "assistant.message" }>;

/** Whether more of the same answer comes after `message`. */
const goesOn = ({ data: { chunkIndex, chunkCount } }: Message): boolean =>
  chunkIndex !== undefined && chunkCount !== undefined && chunkIndex < chunkCount - 1;

/** `parts` as one message: their words and calls, in order. */
const joined = (parts: readonly Message[], last: Message): Message => ({
  ...last,
  data: {
    ...last.data,
    content: parts.map(({ data }) => data.content).join(""),
    toolRequests: parts.flatMap(({ data }) => data.toolRequests ?? []),
  },
});

/** See the top of this file. */
export function createWholeAnswer() {
  let parts: Message[] = [];
  /** What came between the parts, such as the end of a call the runtime answered itself. */
  let between: SessionEvent[] = [];
  /** Settles once the answer under way is whole. */
  let whole = Promise.withResolvers<void>();
  whole.resolve();

  /** The answer held so far, and what came between its parts. */
  const letGo = (): SessionEvent[] => {
    const last = parts.at(-1);
    if (last === undefined) return [];
    const events = [joined(parts, last), ...between];
    parts = [];
    between = [];
    whole.resolve();
    return events;
  };

  return {
    /** What there is to pass on now that `event` has come: nothing while an answer isn't whole. */
    take: (event: SessionEvent): readonly SessionEvent[] => {
      if (event.type === "assistant.message") {
        if (parts.length === 0 && !goesOn(event)) return [event];
        if (parts.length === 0) whole = Promise.withResolvers();
        parts.push(event);
        return goesOn(event) ? [] : letGo();
      }
      // Its last part never came: what there is of it goes before the next model call.
      if (event.type === "assistant.turn_start") return [...letGo(), event];
      if (parts.length === 0) return [event];
      between.push(event);
      return [];
    },
    /** Waits until the answer under way, if any, is whole: no call of it is answered before. */
    known: (): Promise<void> => whole.promise,
  };
}
