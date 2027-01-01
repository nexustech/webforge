import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

const FIXED_SPACE = "\u00a0";

/**
 * `text` as it's typed between the characters `before` and `after`, each of its spaces that a page
 * wouldn't draw made a fixed one: at the line's start, and beside another space. One space after a
 * word stays an ordinary one, at the line's end too, as more words may follow.
 */
function keptSpaces(before: string, text: string, after: string): string {
  return text.replace(/ /g, (space, at: number) => {
    const previous = at === 0 ? before : (text[at - 1] ?? "");
    const followed = at === text.length - 1 && after === " ";
    return /^[ \u00a0\n]?$/.test(previous) || followed ? FIXED_SPACE : space;
  });
}

/**
 * Keeps several spaces typed in a row, as the page draws ordinary ones as one: the gap a person saw
 * as they typed would close once they left the text, and on the site. The browser did this itself
 * until the text being edited was drawn with `pre-wrap` (#3204).
 */
export const TypedSpaces = Extension.create({
  name: "webforgeTypedSpaces",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("webforgeTypedSpaces"),
        props: {
          handleTextInput(view, from, to, text) {
            const { doc, tr } = view.state;
            const [$from, $to] = [doc.resolve(from), doc.resolve(to)];
            if (!text.includes(" ") || !$from.sameParent($to)) return false;
            const { parent } = $from;
            const around = (start: number, end: number) =>
              parent.textBetween(Math.max(0, start), Math.min(end, parent.content.size), "", "\n");
            const kept = keptSpaces(
              around($from.parentOffset - 1, $from.parentOffset),
              text,
              around($to.parentOffset, $to.parentOffset + 1),
            );
            if (kept === text) return false;
            view.dispatch(tr.insertText(kept, from, to).scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});
