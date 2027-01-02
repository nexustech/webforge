import { useState } from "react";
import { useUnsetField } from "../../lib/typing.js";

/** A field's text being typed, and what's wrong with it once it was set, if anything. */
type Draft = {
  readonly text: string;
  readonly problem: string | null;
  /** The value the field held as it was typed. */
  readonly for: string;
  /** Once set with {@link useDraft}'s `finish`: the value the field is to hold, when it has it. */
  readonly setTo?: string | undefined;
  /** Whether it's been set since it was last typed in: nothing is left to set. */
  readonly done?: boolean;
};

/**
 * What came of setting a field's text: the value the field `holds` once it has it, which may not be
 * quite what was typed (spaces at its ends); or `refused`, saying why, or null where the field says
 * nothing.
 */
type DraftSet = { readonly holds: string } | { readonly refused: string | null };

/**
 * The text of a field that sets its value only once it's checked (an anchor ID, CSS classes, a side
 * in px): typed text is a draft, shown in place of `stored`, until it's set or Esc drops it. A
 * draft that fails its check keeps its text and says why. Another `stored` value (Undo, another
 * element) drops the draft, so the field shows what it holds.
 *
 * `save` is what setting the text does, on Enter and as the field is left. It's also run on a draft
 * as the window closes, and before a publish or Ctrl+S (`finishTyping`, #3261), so a field that holds
 * its text back can't lose it; `onlyOnEnter` is for one that drops what leaving it finds unset.
 */
export function useDraft(
  stored: string,
  save: (text: string) => DraftSet,
  { onlyOnEnter = false }: { readonly onlyOnEnter?: boolean } = {},
) {
  const [kept, setDraft] = useState<Draft | null>(null);
  let draft = kept;
  if (draft !== null && draft.setTo === stored && draft.for !== stored) {
    // The value has come: a theme's change waits for a version first. From here on, another value
    // (Undo's) drops the draft as ever.
    draft = draft.text === stored ? null : { ...draft, for: stored, setTo: undefined };
    setDraft(draft);
  }
  const current = draft !== null && draft.for === stored ? draft : null;

  /** Saves `text`, and says whether that changes the value; `after` is the draft left by it. */
  const saved = (text: string | undefined, after: (holds: string) => Draft | null): boolean => {
    if (text === undefined) return false;
    const result = save(text);
    if ("refused" in result) {
      setDraft({ text, problem: result.refused, for: stored });
      return false;
    }
    setDraft(after(result.holds));
    return result.holds !== stored;
  };
  /** Sets what's typed, or `text`: on Enter, and as the field is left. */
  const set = (text?: string): boolean => saved(text ?? current?.text, () => null);
  /**
   * As `set`, the field still in use: it goes on showing the text as it was typed, as a space at its
   * end may have a word to come, and until it holds the value, when that takes a moment.
   */
  const finish = (given?: string): boolean => {
    const text = given ?? current?.text;
    return saved(text, (holds) => ({
      text: text ?? holds,
      problem: null,
      for: stored,
      setTo: holds,
      done: true,
    }));
  };
  useUnsetField(
    current === null || current.done === true || onlyOnEnter ? undefined : () => finish(),
  );
  return {
    /** What the field shows: the draft, or the value it holds. */
    text: current?.text ?? stored,
    /** Whether anything has been typed since the value was last set or the draft dropped. */
    typed: current !== null,
    /** Why the draft couldn't be set, until it's typed again. */
    problem: current?.problem ?? null,
    type: (text: string) => setDraft({ text, problem: null, for: stored, setTo: current?.setTo }),
    set,
    finish,
    /** Drops the draft: on Esc, or as a field that says nothing of a refused one is left. */
    drop: () => setDraft(null),
  };
}
