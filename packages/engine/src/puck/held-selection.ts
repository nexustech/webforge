import type { ChainedCommands, Editor } from "@tiptap/core";
import { Selection } from "@tiptap/pm/state";

/** The words selected in an editor when a dialog opened over it, for its answer to go to. */
export type HeldSelection = {
  /**
   * Whether the editor still has the text it had, structure and formatting included. An AI app can
   * change it while the dialog is open, or take its element away (#3104): the words then have other
   * places, and looking for them could find another copy.
   */
  readonly unchanged: () => boolean;
  /** Selects the words again and starts a chain on them, with the focus back in the editor. */
  readonly chain: () => ChainedCommands;
};

/** Holds the text and the selection `editor` has now. */
export function holdSelection(editor: Editor): HeldSelection {
  const { doc, selection } = editor.state;
  const words = selection.toJSON();
  return {
    unchanged: () => !editor.isDestroyed && editor.state.doc.eq(doc),
    chain: () =>
      editor
        .chain()
        .command(({ tr }) => {
          tr.setSelection(Selection.fromJSON(tr.doc, words));
          return true;
        })
        .focus(),
  };
}
