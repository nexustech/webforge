import { Blockquote } from "@tiptap/extension-blockquote";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { BLOCKS } from "./parse-rich-text.js";

/**
 * `html`, pasted, with each quotation's words as ordinary text. Email programs and older web editors
 * use `<blockquote>` for a reply, or only to indent, and no button takes a quotation off.
 *
 * As it is where it was copied from an editor like this one, which writes `data-pm-slice`: a copy
 * within a site keeps its quotations. Other editors built on ProseMirror write that too, so theirs
 * stay as well.
 */
function withoutQuotations(html: string): string {
  if (!/<blockquote/i.test(html) || html.includes("data-pm-slice")) return html;
  const { body } = new DOMParser().parseFromString(html, "text/html");
  // From the outermost in: one in another is still there once that has gone.
  for (const quotation of body.querySelectorAll("blockquote")) {
    if (quotation.querySelector(BLOCKS) !== null) {
      quotation.replaceWith(...quotation.childNodes);
      continue;
    }
    // Bare words would join the text beside them.
    const paragraph = body.ownerDocument.createElement("p");
    paragraph.append(...quotation.childNodes);
    quotation.replaceWith(paragraph);
  }
  return body.innerHTML;
}

/**
 * A quotation in rich text (#3143), as an imported post or an AI app has one: an editor without it
 * makes each one ordinary text as soon as the text is edited. The canvas's editor and the Edit
 * panel's both take it.
 *
 * It keeps quotations and makes none, as a Quote is the element for a new one: Tiptap's two hidden
 * ways, typing `> ` and Ctrl+Shift+B, are left out. Backspace at its start takes one off.
 */
export const Quotation = Blockquote.extend({
  addInputRules: () => [],
  addKeyboardShortcuts() {
    const backspace = this.parent?.().Backspace;
    return backspace === undefined ? {} : { Backspace: backspace };
  },
  addProseMirrorPlugins: () => [
    new Plugin({
      key: new PluginKey("webforgeQuotation"),
      props: { transformPastedHTML: withoutQuotations },
    }),
  ],
});
