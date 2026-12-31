import type { Editor } from "@tiptap/core";
import type { RewriteAnswer, RewriteHow, RewriteRequest } from "../canvas-engine.js";
import { holdSelection } from "./held-selection.js";
import { putBack, selectedWords } from "./text-put-back.js";

/**
 * Asks the app to rewrite the selected text (G25a, #873): what the person accepted, or
 * `undefined` to leave it.
 */
export type Rewrite = (request: Omit<RewriteRequest, "at">) => Promise<RewriteAnswer | undefined>;

/**
 * Rewrites the text selected in `editor` as `how` says, with what `rewrite` answers (#873): the
 * answer replaces the selection, as text in the formatting that was there ({@link putBack}), once the
 * person has accepted it. Nothing changes if they didn't, or if the text changed while they read it.
 * True if it was replaced.
 */
export async function rewriteSelection(
  editor: Editor,
  how: RewriteHow,
  rewrite: Rewrite,
): Promise<boolean> {
  const { state } = editor;
  if (state.selection.empty) return false;
  const words = selectedWords(state);
  if (words.text === "") return false;
  const held = holdSelection(editor);
  const answer = await rewrite({
    how,
    text: words.text,
    losesFormatting: (text) => putBack(state, words, text)?.loses === true,
  });
  if (answer === undefined) return false;
  if (!held.unchanged()) {
    answer.changed?.();
    return false;
  }
  const put = putBack(editor.state, words, answer.text);
  if (put === undefined) return false;
  // Sure to go in now: the app prepares its undo step.
  answer.applying?.();
  editor.view.dispatch(put.tr);
  editor.commands.focus();
  return true;
}
