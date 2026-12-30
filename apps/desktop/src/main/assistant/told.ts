import { givenKeysIn } from "@webforge/model";
import { TOLD_KEY_MAX, TOLD_MAX } from "../../shared/ipc/ai.js";
import type { ConversationTurn } from "../../shared/ipc/assistant.js";

/**
 * The details the person told the assistant (#3075): what they typed, pasted or answered in the
 * conversation, which a change it makes may repeat without having made them up. Only the details
 * found leave here, as the keys the check compares ("time:09:00"), never the messages; they're kept
 * in memory with the conversation, and are never logged or stored.
 */

/** Each conversation's details, by site. */
export type Told = {
  /**
   * The details told in `turns`, `project`'s conversation, the newest first, at most
   * {@link TOLD_MAX}. Each message and answer is searched once.
   */
  in(project: string, turns: readonly ConversationTurn[]): readonly string[];
  /** Forgets `project`'s, with its conversation. */
  forget(project: string): void;
};

/** See {@link Told}. `find` is a test's, to count the searches. */
export function createTold(find: typeof givenKeysIn = givenKeysIn): Told {
  /** What each message (by its reply's id) and answer (by its question's too) gave, by site. */
  const found = new Map<string, Map<string, readonly string[]>>();
  return {
    in(project, turns) {
      const known = found.get(project) ?? new Map<string, readonly string[]>();
      found.set(project, known);
      const search = (id: string, texts: readonly string[]) => {
        const before = known.get(id);
        if (before !== undefined) return before;
        // The last said first; none longer than a request may hold.
        const keys = [...find(texts)].filter((key) => key.length <= TOLD_KEY_MAX).reverse();
        known.set(id, keys);
        return keys;
      };
      // Offered under *You could ask next* and clicked: the assistant's words, not the person's.
      const offered = new Set<string>();
      const said = turns.flatMap((turn) => {
        const message = offered.has(turn.message.trim())
          ? []
          : [() => search(turn.replyId, [turn.message])];
        for (const suggestion of turn.suggestions ?? []) offered.add(suggestion.trim());
        // An answer counts typed or clicked, as they were asked for it; one not chosen never does.
        const answers = (turn.questions ?? []).flatMap(({ callId, answer }) =>
          answer === undefined
            ? []
            : [
                () =>
                  search(`${turn.replyId} ${callId}`, [
                    answer.answer,
                    ...(answer.note === undefined ? [] : [answer.note]),
                  ]),
              ],
        );
        return [...message, ...answers];
      });
      const told = new Set<string>();
      for (const keysOf of said.reverse()) {
        for (const key of keysOf()) {
          if (told.size === TOLD_MAX) return [...told];
          told.add(key);
        }
      }
      return [...told];
    },
    forget(project) {
      found.delete(project);
    },
  };
}
