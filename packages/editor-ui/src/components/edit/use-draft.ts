import { useState } from "react";

/** A field's text being typed, and what's wrong with it once it was set, if anything. */
type Draft = { readonly text: string; readonly problem: string | null; readonly for: string };

/**
 * The text of a field that sets its value only once it's checked (an anchor ID, CSS classes, a side
 * in px): typed text is a draft, shown in place of `stored`, until it's set or Esc drops it. A
 * draft that fails its check keeps its text and says why. Another `stored` value (Undo, another
 * element) drops the draft, so the field shows what it holds.
 */
export function useDraft(stored: string) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const current = draft !== null && draft.for === stored ? draft : null;
  return {
    /** What the field shows: the draft, or the value it holds. */
    text: current?.text ?? stored,
    /** Whether anything has been typed since the value was last set or the draft dropped. */
    typed: current !== null,
    /** Why the draft couldn't be set, until it's typed again. */
    problem: current?.problem ?? null,
    type: (text: string) => setDraft({ text, problem: null, for: stored }),
    /** Keeps the draft, saying why it can't be set. */
    refuse: (problem: string) => setDraft({ text: current?.text ?? stored, problem, for: stored }),
    /** Drops the draft: once it's set, or on Esc. */
    drop: () => setDraft(null),
  };
}
