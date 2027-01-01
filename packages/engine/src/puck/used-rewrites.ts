import type { EngineEdit, RichTextAt } from "../canvas-engine.js";

/**
 * The assistant's rewrite a person has just used, until its edit arrives (#3122). Puck sends rich
 * text on some time after it's put in, so the edit can't tell by itself that nobody typed it.
 */
export type UsedRewrites = {
  /** A rewrite is going into the text `at`. */
  used(at: RichTextAt): void;
  /** A key was pressed that types: an edit still to come has the person's own words in it. */
  typed(): void;
  /** Whether `edit` is a used rewrite's and nothing else, asked once as it's reported. */
  take(edit: Pick<EngineEdit, "kind" | "nodeId" | "field">): boolean;
};

/** See {@link UsedRewrites}. */
export function usedRewrites(): UsedRewrites {
  let waiting: RichTextAt | null = null;
  return {
    used(at) {
      waiting = at;
    },
    typed() {
      waiting = null;
    },
    take({ kind, nodeId, field }) {
      if (waiting === null || kind !== "text") return false;
      if (waiting.nodeId !== nodeId || waiting.field !== field) return false;
      waiting = null;
      return true;
    },
  };
}
