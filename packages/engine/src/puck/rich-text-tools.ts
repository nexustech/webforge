import { Extension } from "@tiptap/core";
import type { LinkPicker, RichTextAt, TextRewriter, TextSplit } from "../canvas-engine.js";
import type { PuckHandle } from "./engine-support.js";
import { componentIdAt } from "./puck-dom.js";
import { createFormatToolbar } from "./rich-text.js";
import { createTextKeys, type PickLink } from "./text-keys.js";
import type { Rewrite } from "./text-rewrite.js";
import type { UsedRewrites } from "./used-rewrites.js";

/**
 * The rich-text field being edited in Puck (`puck`): the selected element, and the inline field
 * Puck has focused (`text::inline`).
 */
function editingRichText(puck: PuckHandle): RichTextAt | null {
  const state = puck();
  const nodeId = state?.selectedItem?.props.id;
  const focus = state?.appState.ui.field.focus;
  return typeof nodeId === "string" && typeof focus === "string"
    ? { nodeId, field: focus.replace(/::inline$/, "") }
    : null;
}

/**
 * Tells `typedIn` the element whose text an edit on the canvas changed: typing, a deletion, a paste
 * or the toolbar. It hears the editor's own "update", as the timer does that has Puck ignore a
 * change from outside just after one; what Puck reports comes later, and not for every letter. A
 * text put in from outside sends none.
 */
const createTypedIn = (typedIn: (id: string) => void) =>
  Extension.create({
    name: "webforgeTypedIn",
    onUpdate({ editor }) {
      const id = componentIdAt(editor.view.dom);
      if (id !== null) typedIn(id);
    },
  });

/**
 * What rich text on the canvas gets beyond Puck's own (F-ED-18, F-ED-27): the format toolbar, with
 * links picked by the app's picker once it gives one, and the keys Mod + K, Alt + Enter and
 * Shift + Space. A split (Alt + Enter) is reported through `split` once `whenSent` says the last
 * keystrokes Puck still held back have gone, so the step before it has them and undoing the split
 * gives back all that was typed. `typedIn` is told each element whose text is edited there, and
 * `rewrites` a rewrite the person uses, as it goes in.
 */
export function createRichTextTools(
  puck: PuckHandle,
  split: (split: TextSplit) => void,
  whenSent: (run: () => void) => void,
  typedIn: (id: string) => void,
  rewrites: Pick<UsedRewrites, "used">,
) {
  /** Picks links for the format toolbar; none until the app gives one. */
  let linkPicker: LinkPicker | null = null;
  // Read when the toolbar's Link button is clicked, before the dialog takes focus.
  const pickLink = (): PickLink | null => {
    const picker = linkPicker;
    return picker === null ? null : (current) => picker(current, editingRichText(puck));
  };
  /** Rewrites selected text with the assistant (#873); none while the app gives none. */
  let textRewriter: TextRewriter | null = null;
  // Read as the toolbar draws, and the field when the menu is used, before the dialog takes focus.
  const rewrite = (): Rewrite | null => {
    const rewriter = textRewriter;
    return rewriter === null
      ? null
      : async (request) => {
          const at = editingRichText(puck);
          const answer = await rewriter({ ...request, at });
          if (answer === undefined || at === null) return answer;
          return {
            ...answer,
            applying: () => {
              // The app's first: it may send on what was typed before, an edit of its own.
              answer.applying?.();
              rewrites.used(at);
            },
          };
        };
  };
  return {
    tools: {
      toolbar: createFormatToolbar(pickLink, rewrite),
      extensions: [
        createTypedIn(typedIn),
        createTextKeys({
          pickLink,
          split: (halves) => {
            const at = editingRichText(puck);
            if (at !== null) whenSent(() => split({ ...at, ...halves }));
          },
        }),
      ],
    },
    setLinkPicker(picker: LinkPicker | null) {
      linkPicker = picker;
    },
    setTextRewriter(rewriter: TextRewriter | null) {
      textRewriter = rewriter;
    },
  };
}
