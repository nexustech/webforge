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
     * `ours` is asked before each: whether the runtime still offers our tools alone. Told as the
     * model asks, before the runtime starts any.
     */
    take: (
      calls: readonly AskedCall[],
      ours: () => Promise<boolean>,
      begin: (calls: readonly ChatToolCall[]) => Turn,
    ): Promise<void> => {
      for (const { toolCallId, name } of calls)
        if (names.has(name)) slots.set(toolCallId, newSlot());
      const mine = new Map(slots);
      const done = before.then(() => answerAll(calls, mine, ours, begin));
      before = done.catch(() => undefined);
      return done;
    },
  };

  async function answerAll(
    calls: readonly AskedCall[],
    slotsOf: ReadonlyMap<string, Slot>,
    ours: () => Promise<boolean>,
    begin: (calls: readonly ChatToolCall[]) => Turn,
  ): Promise<void> {
    const taken = calls.map(({ toolCallId: id, name, arguments: input = {} }) => ({
      id,
      type: "function" as const,
      function: { name, arguments: JSON.stringify(input) },
    }));
    const turn = begin(taken);
    let last: { readonly slot: Slot; readonly text: string } | undefined;
    for (const call of taken) {
      const mine = names.has(call.function.name) ? slotsOf.get(call.id) : undefined;
      const reached = mine && (await Promise.race([mine.reached.promise, stopped]));
      if (!(await ours()) || signal.aborted) return;
      // The runtime shows arguments that aren't JSON as an empty input, which may be a good one.
      if (reached === null) call.function.arguments = UNREADABLE;
      const text = await turn.answer(call);
      if (text === undefined) return;
      if (mine === undefined || reached === null) continue;
      last?.slot.answered.resolve(last.text);
      last = { slot: mine, text };
    }
    const more = await turn.after();
    if (more === undefined || last === undefined) return;
    last.slot.answered.resolve(
      more.text === undefined ? last.text : `${last.text}\n\n${more.text}`,
    );
  }
}
