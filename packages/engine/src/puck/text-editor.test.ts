// @vitest-environment happy-dom
import { PuckRichText } from "@puckeditor/core/rich-text";
import { type Editor, getSchema } from "@tiptap/core";
import { reason } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { richTextField } from "./rich-text.js";
import { createTextEditor, type TextEditor, type TextEditorOptions } from "./text-editor.js";

// The editor of rich text outside the canvas (#2853), as the Edit panel's field uses it.

let made: TextEditor | undefined;
afterEach(() => {
  made?.destroy();
  made = undefined;
  document.body.replaceChildren();
});

/** An editor of `text`, with what it sent, and Tiptap's own editor to type and select with. */
function editing(text: string, options: Partial<TextEditorOptions> = {}) {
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
  made = editor;
  const box = element.querySelector<HTMLElement & { editor?: Editor }>(".ProseMirror");
  if (box?.editor === undefined) throw new Error("no editor");
  const tiptap = box.editor;
  /** Selects the first `words` in the text. */
  const select = (words: string) => {
    tiptap.state.doc.descendants((node, at) => {
      const start = node.isText ? (node.text ?? "").indexOf(words) : -1;
      if (start < 0) return;
      tiptap.commands.setTextSelection({ from: at + start, to: at + start + words.length });
    });
  };
  return { editor, sent, box, tiptap, select };
}

/** Pastes `text`, and `html` as a page or Word gives it, at the selection, from the clipboard. */
function paste({ view }: Editor, text: string, html?: string) {
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);
  if (html !== undefined) clipboardData.setData("text/html", html);
  view.dom.dispatchEvent(
    new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
  );
}

describe("createTextEditor (#2853)", () => {
  it("has the canvas's schema: the same nodes and marks, each written the same way", () => {
    const { tiptap } = editing("<p>Bread</p>");
    // As Puck's own editor puts it together, from the field the canvas gives it.
    const { options, tiptap: extra } = richTextField("Text", true);
    const canvas = getSchema([PuckRichText.configure(options ?? {}), ...(extra?.extensions ?? [])]);
    const shape = (schema: typeof canvas) => ({
      nodes: Object.keys(schema.nodes).toSorted(),
      marks: Object.keys(schema.marks).toSorted(),
    });
    expect(shape(tiptap.schema)).toEqual(shape(canvas));
  });

  it("keeps only the site's formatting from a paste, and reads Markdown", () => {
    const { tiptap, sent } = editing("<p></p>");
    paste(
      tiptap,
      "",
      '<h2 style="color:red">Our <b>bread</b></h2><table><tr><td>Rye</td></tr></table><p><a href="javascript:x()">no</a></p>',
    );
    const kept = sent.at(-1) ?? "";
    expect(kept).toContain("<strong>bread</strong>");
    expect(kept).not.toMatch(/<h2|<table|style=|javascript/);

    tiptap.commands.setContent("<p></p>");
    paste(tiptap, "Open **daily**\n\n- Bread");
    expect(sent.at(-1)).toBe("<p>Open <strong>daily</strong></p><ul><li><p>Bread</p></li></ul>");
  });

  it("sends nothing as it opens, though it would write the text differently itself", () => {
    // <b> and no paragraph: both are other in the editor's own hand.
    const { editor, sent, tiptap } = editing("Our <b>bread</b>");
    editor.setBox({ id: "field" }, true);
    editor.setText("Our <b>bread</b>");
    tiptap.commands.focus();
    tiptap.commands.setTextSelection(2);
    expect(tiptap.getHTML()).toBe("<p>Our <strong>bread</strong></p>");
    expect(sent).toEqual([]);
  });

  it("takes the site's text in place of its own, sending nothing, with the caret where it was", () => {
    const { editor, sent, tiptap } = editing("<p>Bread</p>");
    tiptap.commands.setTextSelection(3);
    editor.setText("<p>Breads</p>");
    expect(tiptap.getHTML()).toBe("<p>Breads</p>");
    expect(tiptap.state.selection.from).toBe(3);
    editor.setText("");
    expect(tiptap.getHTML()).toBe("<p></p>");
    expect(sent).toEqual([]);
  });

  it("keeps every space of a text, as the canvas does", () => {
    const { editor, tiptap } = editing("<p>Mon  9–5</p>");
    expect(tiptap.getHTML()).toBe("<p>Mon  9–5</p>");
    editor.setText("<p>Tue  9–5</p>");
    expect(tiptap.getHTML()).toBe("<p>Tue  9–5</p>");
  });

  it.each([
    ["Fish &amp; chips", "<p>Fish &amp; chips</p>"],
    ["Was <s>£4</s> <code>now</code> £3", "<p>Was £4 now £3</p>"],
    ["2 &lt; 3", "<p>2 &lt; 3</p>"],
  ])("puts %s back as it opened it, never as its codes or tags", (stored, written) => {
    const { editor, sent, tiptap } = editing(stored);
    expect(tiptap.getHTML()).toBe(written);
    tiptap.commands.insertContentAt(1, "a");
    // An Undo of it.
    editor.setText(stored);
    expect(tiptap.getHTML()).toBe(written);
    tiptap.commands.insertContentAt(1, "b");
    expect(sent.at(-1)).toBe(written.replace("<p>", "<p>b"));
  });

  it.each([
    [
      "a list",
      "<ul>\n    <li>Rye</li>\n    <li>\n        <p>Oat</p>\n    </li>\n</ul>\n",
      "<ul><li><p>Rye</p></li><li><p>Oat</p></li></ul>",
    ],
    ["two paragraphs", "\n<p>Rye</p>\n\n<p>Oat</p>\n", "<p>Rye</p><p>Oat</p>"],
  ])("adds nothing blank to %s laid out on indented lines", (_what, stored, written) => {
    const { editor, tiptap } = editing(stored);
    expect(tiptap.getHTML()).toBe(written);
    editor.setText("<p>Other</p>");
    editor.setText(stored);
    expect(tiptap.getHTML()).toBe(written);
  });

  it("keeps the spaces between words, and makes one space of a line's end in the HTML (#3056)", () => {
    const { tiptap } = editing(
      "<p><b>Our</b>  <i>rye</i>\n<u>bread</u></p><p> </p><p>Baked\ndaily</p>",
    );
    expect(tiptap.state.doc.textBetween(0, tiptap.state.doc.content.size, "|")).toBe(
      "Our  rye bread| |Baked daily",
    );
    expect(tiptap.getHTML()).not.toContain("<br");
  });

  it("takes a text longer than it may be back from an Undo, sending nothing (#3056)", () => {
    const { editor, sent, tiptap } = editing("<p>Our bread</p>", { maxLength: 30 });
    const long = `<p><b>${"a".repeat(20)}</b>\n<i>${"b".repeat(20)}</i></p>`;
    editor.setText(long);
    expect(tiptap.getText()).toBe(`${"a".repeat(20)} ${"b".repeat(20)}`);
    expect(editor.getState().refused).toBe(false);
    expect(sent).toEqual([]);
  });

  it("leaves the text alone when it's given back what it sent", () => {
    const { editor, sent, tiptap } = editing("<p>Bread</p>");
    tiptap.commands.insertContentAt(6, "s");
    expect(sent).toEqual(["<p>Breads</p>"]);
    const { doc } = tiptap.state;
    editor.setText("<p>Breads</p>");
    expect(tiptap.state.doc).toBe(doc);
  });

  it("sends an emptied text as the canvas does, an empty paragraph", () => {
    const { sent, tiptap } = editing("<p>Bread</p>");
    tiptap.commands.setTextSelection({ from: 1, to: 6 });
    tiptap.commands.deleteSelection();
    expect(sent).toEqual(["<p></p>"]);
  });

  it("turns each format on and off, and says which are on", () => {
    const { editor, sent, select } = editing("<p>Our bread</p>");
    select("bread");
    for (const [format, html] of [
      ["bold", "<p>Our <strong>bread</strong></p>"],
      ["italic", "<p>Our <em>bread</em></p>"],
      ["underline", "<p>Our <u>bread</u></p>"],
      ["bulletList", "<ul><li><p>Our bread</p></li></ul>"],
      ["orderedList", "<ol><li><p>Our bread</p></li></ol>"],
    ] as const) {
      editor.toggle(format);
      expect(sent.at(-1)).toBe(html);
      expect(editor.getState().formats).toEqual([format]);
      editor.toggle(format);
      expect(sent.at(-1)).toBe("<p>Our bread</p>");
    }
    editor.align("center");
    expect(sent.at(-1)).toBe('<p style="text-align: center;">Our bread</p>');
    expect(editor.getState().alignment).toBe("center");
  });

  it("gives the selected text a theme role's colour, and takes it away", () => {
    const { editor, sent, select } = editing("<p>Our bread</p>");
    select("bread");
    for (const name of ["themeHighlight", "themeColor"] as const) {
      const [role] = editor.offeredRoles[name];
      if (role === undefined) throw new Error("no roles");
      editor.setRole(name, role);
      expect(sent.at(-1)).toMatch(/<span class="[^"]+">bread<\/span>/);
      expect(editor.getState().roles[name]).toBe(role);
      editor.setRole(name, "");
      expect(sent.at(-1)).toBe("<p>Our bread</p>");
    }
  });

  it("links the selected text, says why it can't without any, and takes a link away", async () => {
    const pickLink = vi.fn(async () => ({
      link: { href: "https://a.example", newTab: false },
    }));
    const { editor, sent, tiptap, select } = editing("<p>Our bread</p>", { pickLink });
    tiptap.commands.setTextSelection(2);
    expect(editor.getState().linkOff).toBe(reason("canvas.richText.noText"));
    select("bread");
    expect(editor.getState().linkOff).toBeUndefined();
    editor.link();
    await vi.waitFor(() =>
      expect(sent).toEqual(['<p>Our <a href="https://a.example">bread</a></p>']),
    );
    tiptap.commands.setTextSelection(7);
    expect(editor.getState()).toMatchObject({ inLink: true, linkOff: undefined });
    editor.removeLink();
    expect(sent.at(-1)).toBe("<p>Our bread</p>");
  });

  it("asks for a link from the keyboard, and splits nothing on Alt+Enter", () => {
    const pickLink = vi.fn(async () => undefined);
    const { sent, tiptap, select } = editing("<p>Our bread</p>", { pickLink });
    select("bread");
    tiptap.commands.keyboardShortcut("Mod-k");
    expect(pickLink).toHaveBeenCalledOnce();
    tiptap.commands.keyboardShortcut("Alt-Enter");
    expect(sent).toEqual([]);
  });

  it("refuses a paste past the longest text whole, says so, and lets a long one be shortened", async () => {
    const { editor, sent, tiptap } = editing("<p>Our bread</p>", { maxLength: 30 });
    const changed = vi.fn();
    editor.subscribe(changed);
    tiptap.commands.setTextSelection(10);
    paste(tiptap, " and cakes and coffee");
    expect(sent).toEqual([]);
    expect(tiptap.getHTML()).toBe("<p>Our bread</p>");
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    expect(editor.getState().refused).toBe(true);
    // What fits goes in, and the note goes.
    paste(tiptap, " today");
    expect(sent).toEqual(["<p>Our bread today</p>"]);
    expect(editor.getState()).toMatchObject({ refused: false, length: 22 });

    // One longer already, from the site: kept, and shortened a letter at a time.
    const long = `<p>${"a".repeat(40)}</p>`;
    editor.setText(long);
    expect(tiptap.getHTML()).toBe(long);
    tiptap.commands.deleteRange({ from: 1, to: 2 });
    expect(sent.at(-1)).toBe(`<p>${"a".repeat(39)}</p>`);

    // Written longer here than the site has it: only what the site would find shorter goes.
    editor.setText(`<b>${"a".repeat(40)}</b>`);
    const before = sent.length;
    tiptap.commands.deleteRange({ from: 1, to: 2 });
    expect(sent).toHaveLength(before);
    tiptap.commands.deleteRange({ from: 1, to: 25 });
    expect(sent.at(-1)).toBe(`<p><strong>${"a".repeat(16)}</strong></p>`);
  });

  it("leaves Tab to the browser, in a list too, and keeps every other key", () => {
    const { editor, box, sent, tiptap } = editing(
      "<ul><li><p>One</p></li><li><p>Two</p></li></ul>",
    );
    editor.setBox({ id: "field", "aria-label": "Blurb" }, true);
    expect(box.id).toBe("field");
    tiptap.commands.setTextSelection(10);
    for (const shiftKey of [false, true]) {
      const tab = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      box.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(false);
    }
    expect(sent).toEqual([]);
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    box.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
  });

  it("can't be typed in while it's off", () => {
    const { editor, box, sent } = editing("<p>Bread</p>");
    editor.setBox({}, false);
    expect(box.getAttribute("contenteditable")).toBe("false");
    expect(sent).toEqual([]);
  });
});
