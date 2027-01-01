import { Editor, type EditorOptions } from "@tiptap/core";
import { onTestFinished } from "vitest";
import { createTextEditor, type TextEditorOptions } from "./text-editor.js";

/**
 * Tiptap's own editor, destroyed as the test ends, however many it makes: the library has timers
 * that read the page, and one left open can find it gone once the file has ended.
 */
export function testEditor(options: Partial<EditorOptions>): Editor {
  const editor = new Editor(options);
  onTestFinished(() => editor.destroy());
  return editor;
}

/**
 * An editor of `text` as the Edit panel has one, with what it sent, its box, and Tiptap's own editor
 * to type and select with. The test destroys it.
 */
export function panelEditor(text: string, options: Partial<TextEditorOptions> = {}) {
  const element = document.body.appendChild(document.createElement("div"));
  const sent: string[] = [];
  const editor = createTextEditor({
    element,
    text,
    maxLength: 20_000,
    onChange: (next) => sent.push(next),
    pickLink: async () => undefined,
    ...options,
  });
  return { editor, sent, ...tiptapIn(element) };
}

/** The box of the text editor in `host`, the canvas's or the Edit panel's, and Tiptap's own editor. */
export function tiptapIn(host: HTMLElement) {
  const box = host.querySelector<HTMLElement & { editor?: Editor }>(".ProseMirror");
  if (box?.editor === undefined) throw new Error("no editor");
  return { box, tiptap: box.editor };
}

/** Where the first `words` start in `doc`. */
export function placeIn(doc: Editor["state"]["doc"], words: string): number {
  let place = -1;
  doc.descendants((node, at) => {
    const start = node.isText ? (node.text ?? "").indexOf(words) : -1;
    if (start >= 0 && place < 0) place = at + start;
  });
  if (place < 0) throw new Error(`no "${words}"`);
  return place;
}

/** Pastes `text`, and `html` as a page or Word gives it, at the selection, from the clipboard. */
export function paste({ view }: Editor, text: string, html?: string): void {
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);
  if (html !== undefined) clipboardData.setData("text/html", html);
  view.dom.dispatchEvent(
    new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
  );
}
