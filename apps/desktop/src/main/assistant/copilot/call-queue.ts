import type { ChatToolCall } from "../chat-client.js";
import type { SessionCall } from "./session.js";

/**
 * The calls of one model call, answered one at a time in the order the model asked for them
 * (6.37c): the runtime starts them all at once, in any order, and the reply's rules take turns.
 *
 * Each of ours is answered once the next has been, and the last once all are: what the rules add
 * before the model writes again goes with it. A name the model made up goes through the rules too,
 * as it does over HTTP, though the runtime has answered it. So does one of ours whose arguments
 * aren't JSON or don't fit its schema, which the runtime answers and never gives us.
 */

/** A call as the runtime says the model asked for it. */
export type AskedCall = {
  readonly toolCallId: string;
  readonly name: string;
  readonly arguments?: unknown;
};

/** What the reply does with the calls of one model call, in turn. */
export type Turn = {
  /** The next one's answer for the model: undefined once the reply has ended. */
  answer(call: ChatToolCall): Promise<string | undefined>;
  /** Once all have one: what goes with the last, if anything. Undefined as for `answer`. */
  after(): Promise<{ readonly text?: string } | undefined>;
};

/** Arguments that aren't JSON, for a call the runtime refused: the rules refuse it too. */
const UNREADABLE = "{";

type Slot = {
  /** Its input once the runtime calls it, or null once the runtime has answered it itself. */
  readonly reached: PromiseWithResolvers<{ readonly input: unknown } | null>;
  readonly answered: PromiseWithResolvers<string>;
};

const newSlot = (): Slot => ({
  reached: Promise.withResolvers(),
  answered: Promise.withResolvers(),
});

/** The queue of a reply whose own tools are `names`. It takes no more once `signal` aborts. */
export function createCallQueue(names: ReadonlySet<string>, signal: AbortSignal) {
  /** The latest call of ours with each id: a model may number each model call's from the start. */
  const slots = new Map<string, Slot>();
  /** The last model call's turn, for the next one's to follow. */
  let before = Promise.resolve();
  const stopped = new Promise<null>((stop) => {
    signal.addEventListener("abort", () => stop(null), { once: true });
  });

  return {
    /** The runtime calls one of ours: its answer, once its turn has come. */
    call: ({ id, input }: SessionCall): Promise<string> => {
      const asked = slots.get(id);
      asked?.reached.resolve({ input });
      return (
        asked?.answered.promise ?? Promise.reject(new Error("The model asked for no such call"))
      );
    },
    /** The runtime has `id`'s answer: its own, if the call never reached us. */
    finished: (id: string): void => slots.get(id)?.reached.resolve(null),
    /**
     * Takes the calls of one model call, once those of the last are done, as `begin` says for them.
     * Told as the model asks, before the runtime starts any.
     */
    take: (
      calls: readonly AskedCall[],
      begin: (calls: readonly ChatToolCall[]) => Turn,
    ): Promise<void> => {
      for (const { toolCallId, name } of calls) {
        if (names.has(name)) slots.set(toolCallId, newSlot());
      }
      const asked = calls.map(({ toolCallId: id, name, arguments: input = {} }) => ({
        slot: names.has(name) ? slots.get(id) : undefined,
        call: {
          id,
          type: "function" as const,
          function: { name, arguments: JSON.stringify(input) },
        },
      }));
      const done = before.then(() => answerAll(asked, begin(asked.map(({ call }) => call))));
      before = done.catch(() => undefined);
      return done;
    },
  };

  async function answerAll(
    asked: readonly { readonly slot: Slot | undefined; readonly call: ChatToolCall }[],
    turn: Turn,
  ): Promise<void> {
    let last: { readonly slot: Slot; readonly text: string } | undefined;
    for (const { slot, call } of asked) {
      const reached = slot && (await Promise.race([slot.reached.promise, stopped]));
      if (signal.aborted) return;
      // The runtime shows arguments that aren't JSON as an empty input, which may be a good one.
      const refused = reached === null;
      const text = await turn.answer(
        refused ? { ...call, function: { ...call.function, arguments: UNREADABLE } } : call,
      );
      if (text === undefined) return;
      if (slot === undefined || refused) continue;
      if (last?.slot === slot) {
        // Two calls the model gave one id have one answer between them: both of theirs.
        last = { slot, text: `${last.text}\n\n${text}` };
        continue;
      }
      last?.slot.answered.resolve(last.text);
      last = { slot, text };
    }
    const more = await turn.after();
    if (more === undefined || last === undefined) return;
    last.slot.answered.resolve(
      more.text === undefined ? last.text : `${last.text}\n\n${more.text}`,
    );
  }
}
