import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/**
 * Has the text editor library read the browser's caret now. It learns that the caret has moved only
 * from the document's `selectionchange`, which a busy page gets late, and reads it as soon as it has
 * one: so it's sent one. An editor without the focus takes no notice, so another in the same
 * document is left alone.
 *
 * Never while an input method is composing: the library reads the caret itself as that starts, and
 * reading it again could end the composition.
 */
export function readCaret(view: EditorView): void {
  if (view.composing) return;
  view.dom.ownerDocument.dispatchEvent(new Event("selectionchange"));
}

/**
 * Reads the caret before the library uses the one it knows, at the moments an old one does harm:
 * - **before a key, a cut, a copy or a paste** (#3079): Enter just after End split the text where the
 *   caret had been;
 * - **as the mouse goes down anywhere in the document** (#3079): a format button works on the
 *   selection, and pressing it can take the focus, after which the library reads no more.
 *
 * Not after the focus: the library does that right itself since `prosemirror-view` 1.42.9, which
 * `pnpm-workspace.yaml` holds it at. 20 ms after the focus it puts the caret it knows back on the
 * page, but now only if the page's caret is still where the focus found it. Before, it also undid a
 * move made since, and Backspace took a letter elsewhere (#3094, #3215). Reading the caret in a
 * timer of our own just before the library's wasn't enough: the move could fall between the two.
 *
 * The library has a quiet spell, 50 ms in which `selectionchange` has it put its caret back rather
 * than read the page's. This can't fall in one: `suppressSelectionUpdates` is called only behind its
 * checks for Chrome on Android and for Internet Explorer 11.
 */
export const ReadCaret = Extension.create({
  name: "webforgeReadCaret",
  addProseMirrorPlugins() {
    let stopListening = () => {};
    // While the text has the focus, on the document it's in then: the canvas's editor is made in the
    // app's document, and moved into the page's.
    const listen = (view: EditorView) => {
      stopListening();
      const { ownerDocument } = view.dom;
      const pressed = () => readCaret(view);
      ownerDocument.addEventListener("pointerdown", pressed, true);
      stopListening = () => ownerDocument.removeEventListener("pointerdown", pressed, true);
    };
    const read = (view: EditorView) => {
      readCaret(view);
      return false;
    };
    return [
      new Plugin({
        key: new PluginKey("webforgeReadCaret"),
        view: (view) => {
          // Made again while the text is edited, whenever the editor's plugins change.
          if (view.hasFocus()) listen(view);
          return { destroy: () => stopListening() };
        },
        props: {
          handleDOMEvents: {
            // 229 is a key an input method has taken, the one that starts a composition included.
            keydown: (view, event) =>
              event.isComposing || event.keyCode === 229 ? false : read(view),
            // From the menus too, where no key comes first.
            cut: read,
            copy: read,
            paste: read,
            focus: (view) => {
              listen(view);
              return false;
            },
            blur: () => {
              stopListening();
              return false;
            },
          },
        },
      }),
    ];
  },
});
