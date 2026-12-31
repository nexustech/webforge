import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** How long after the focus the library puts back the caret it knows (`handlers.focus`). */
const FOCUS_MS = 20;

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
  if (view.isDestroyed || view.composing) return;
  view.dom.ownerDocument.dispatchEvent(new Event("selectionchange"));
}

/**
 * Reads the caret before the library uses the one it knows, at the moments an old one does harm:
 * - **before a key, a cut, a copy or a paste** (#3079): Enter just after End split the text where the
 *   caret had been;
 * - **as the mouse goes down anywhere in the document** (#3079): a format button works on the
 *   selection, and pressing it can take the focus, after which the library reads no more;
 * - **just before the library's own timer after the focus** (#3094), which puts its caret back on the
 *   page when the two differ: a move made since was undone, and Backspace took a letter elsewhere.
 *   A plugin's handler runs before the library's, so this timer is set first, and equal timers run in
 *   the order they were set.
 *
 * What's left: a browser may put a key ahead of a waiting timer, so one could fall between the two
 * timers. The key still acts in the right place, but the caret it leaves could be put back. That
 * hasn't been seen. If it is, the way out is to patch the library's timer.
 *
 * The library has a quiet spell, 50 ms in which `selectionchange` has it put its caret back rather
 * than read the page's. This can't fall in one: `suppressSelectionUpdates` is called only behind its
 * checks for Chrome on Android and for Internet Explorer 11.
 */
export const ReadCaret = Extension.create({
  name: "webforgeReadCaret",
  addProseMirrorPlugins() {
    // One for each focus, as the library has: a focus that soon follows another doesn't stop the
    // library's first timer, so it mustn't stop ours.
    const timers = new Set<ReturnType<typeof setTimeout>>();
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
          return {
            destroy: () => {
              for (const timer of timers) clearTimeout(timer);
              stopListening();
            },
          };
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
              const timer = setTimeout(() => {
                timers.delete(timer);
                if (view.hasFocus()) readCaret(view);
              }, FOCUS_MS);
              timers.add(timer);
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
