// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { DEFAULT_THEME, markdownToRichText, type PageDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { CanvasEngine, EngineEdit } from "../canvas-engine.js";
import { createPuckEngine } from "./puck-engine.js";
import { settle } from "./settle.test-helper.js";
import type { TextEditor } from "./text-editor.js";
import { panelEditor, paste, placeIn, tiptapIn } from "./text-editor.test-helper.js";
import { splitAtSelection } from "./text-keys.js";

// Quotations in a text (#3143): an imported post's stay quotations when the text is edited, on the
// canvas and in the Edit panel, and no key or button makes one.

/** Quotations as a post's Markdown has them. */
const POSTS = {
  "one line": "> Best bread in town",
  "two paragraphs": "Before\n\n> Best bread\n>\n> Sam said so\n\nAfter",
  "bold and a link": "> The **best** bread at [Rosa's](https://example.org/a)",
  "a line break": "> One  \n> Two",
  "a list in it": "> Buy:\n>\n> - Bread\n> - Cake",
  "one in another": "> Outer\n>\n> > Inner",
  "between texts": "One\n\n> Two\n\nThree",
};
const quotationsIn = (html: string) => html.split("<blockquote>").length - 1;

let panel: TextEditor | undefined;
let engine: CanvasEngine | undefined;
afterEach(async () => {
  panel?.destroy();
  panel = undefined;
  if (engine !== undefined) {
    engine.destroy();
    engine = undefined;
    await settle(60);
  }
  document.body.replaceChildren();
});

/** The Edit panel's editor of `text`, and what it sends. */
function inPanel(text: string) {
  panel?.destroy();
  const { editor: field, tiptap: editor, sent } = panelEditor(text);
  panel = field;
  return { field, editor, sent };
}

const library: ComponentLibrary = {
  components: {
    Text: {
      label: "Text",
      fields: { body: { kind: "richtext", label: "Text", inline: true } },
      defaults: { body: "" },
      render: ({ values }) => <div>{values.body as never}</div>,
    },
  },
};
const pageOf = (body: string): PageDoc => ({
  root: { props: {} },
  content: [{ type: "Text", props: { id: "text", body } }],
});

/** The canvas's editor of `text`, its element selected, and what it sends. */
async function onCanvas(text: string) {
  const host = document.body.appendChild(document.createElement("div"));
  const made = createPuckEngine({ iframe: false });
  engine = made;
  const edits: EngineEdit[] = [];
  made.onUserEdit((edit) => edits.push(edit));
  await act(async () => {
    made.mount(host, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
    made.loadPage(pageOf(text), { header: [], footer: [] });
  });
  await settle(60);
  await act(async () => made.select("text"));
  await settle(60);
  await act(async () => void tiptapIn(host).tiptap.commands.focus());
  await settle(60);
  return {
    editor: () => tiptapIn(host).tiptap,
    sent: () => edits.map((edit) => edit.page?.content[0]?.props.body),
    /** The text from outside, as an Undo gives it. */
    give: async (body: string) => {
      await act(async () => made.applyChange({ page: pageOf(body) }));
      await settle(60);
    },
  };
}

/** Puts the caret at the start of `words`, or at their end. */
function caretAt(editor: Editor, words: string, end = false): void {
  const start = placeIn(editor.state.doc, words);
  editor.commands.setTextSelection(end ? start + words.length : start);
}

/** Presses `key` in the text, from the page down: Puck stopped Backspace on its way (#3094). */
function press(editor: Editor, key: string, more: KeyboardEventInit = {}): void {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
  // What a shortcut with Shift is looked up by, which happy-dom leaves at 0.
  if (key.length === 1) Object.defineProperty(event, "keyCode", { value: key.charCodeAt(0) });
  editor.view.dom.dispatchEvent(event);
}

describe("a quotation in a text (#3143)", () => {
  it.each(Object.entries(POSTS))(
    "stays one through an edit, in both editors: %s",
    async (_, post) => {
      const text = markdownToRichText(post);
      expect(quotationsIn(text)).toBeGreaterThan(0);

      const { editor, sent } = inPanel(text);
      // Opening it changes nothing.
      expect([editor.getHTML(), sent]).toEqual([text, []]);
      editor.commands.insertContentAt(editor.state.doc.content.size - 1, "!");
      expect(quotationsIn(sent.at(-1) ?? "")).toBe(quotationsIn(text));

      const canvas = await onCanvas(text);
      expect([canvas.editor().getHTML(), canvas.sent()]).toEqual([text, []]);
      await act(async () => {
        canvas.editor().commands.insertContentAt(canvas.editor().state.doc.content.size - 1, "!");
      });
      await settle(60);
      expect(canvas.sent().at(-1)).toBe(sent.at(-1));
    },
  );

  const QUOTED = "<p>One</p><blockquote><p>Two</p><p>Three</p></blockquote><p>Four</p>";

  it("isn't made by typing “> ”, nor by Ctrl+Shift+B", () => {
    const { editor } = inPanel("<p>&gt;</p>");
    caretAt(editor, ">", true);
    const { from } = editor.state.selection;
    const typed = editor.view.someProp("handleTextInput", (handle) =>
      handle(editor.view, from, from, " ", () => editor.state.tr.insertText(" ")),
    );
    expect(typed).toBeUndefined();
    for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
      press(editor, "B", { ...mod, shiftKey: true });
    }
    expect(editor.getHTML()).toBe("<p>&gt;</p>");
  });

  it("is taken off by Backspace at its start, a paragraph at a time", () => {
    const { editor } = inPanel(QUOTED);
    caretAt(editor, "Two");
    press(editor, "Backspace");
    expect(editor.getHTML()).toBe(
      "<p>One</p><p>Two</p><blockquote><p>Three</p></blockquote><p>Four</p>",
    );
    caretAt(editor, "Three");
    press(editor, "Backspace");
    expect(editor.getHTML()).toBe("<p>One</p><p>Two</p><p>Three</p><p>Four</p>");
  });

  it.each([
    [
      "takes its second paragraph alone off",
      "Three",
      "<p>One</p><blockquote><p>Two</p></blockquote><p>Three</p><p>Four</p>",
    ],
    [
      "joins the paragraph after it to its last line, making no paragraph of it a quoted one",
      "Four",
      "<p>One</p><blockquote><p>Two</p><p>ThreeFour</p></blockquote>",
    ],
  ])("%s with Backspace, in both editors", async (_, words, html) => {
    const { editor, sent } = inPanel(QUOTED);
    caretAt(editor, words);
    press(editor, "Backspace");
    expect([editor.getHTML(), sent]).toEqual([html, [html]]);

    const canvas = await onCanvas(QUOTED);
    await act(async () => {
      caretAt(canvas.editor(), words);
      press(canvas.editor(), "Backspace");
    });
    await settle(60);
    expect([canvas.editor().getHTML(), canvas.sent()]).toEqual([html, [html]]);
  });

  it("goes into no list before it as Backspace takes it off", () => {
    const { editor } = inPanel("<ul><li><p>One</p></li></ul><blockquote><p>Two</p></blockquote>");
    caretAt(editor, "Two");
    press(editor, "Backspace");
    expect(editor.getHTML()).toBe("<ul><li><p>One</p></li></ul><p>Two</p>");
  });

  it("goes on with Enter, and ends with Enter on an empty last line", () => {
    const { editor } = inPanel(QUOTED);
    caretAt(editor, "Three", true);
    press(editor, "Enter");
    expect(editor.getHTML()).toContain("<p>Three</p><p></p></blockquote><p>Four</p>");
    press(editor, "Enter");
    expect(editor.getHTML()).toContain("<p>Three</p></blockquote><p></p><p>Four</p>");
  });

  it("holds a list, and stays on both sides of a split", () => {
    const { field, editor } = inPanel(QUOTED);
    caretAt(editor, "Two");
    field.toggle("bulletList");
    expect(editor.getHTML()).toContain("<blockquote><ul><li><p>Two</p></li></ul><p>Three</p>");
    field.toggle("bulletList");
    expect(editor.getHTML()).toBe(QUOTED);

    caretAt(editor, "Three");
    const halves = splitAtSelection(editor);
    expect([halves.before, halves.after].map(quotationsIn)).toEqual([1, 1]);
  });

  it("comes back whole when bullets put on everything are undone, as one change", async () => {
    const { field, editor, sent } = inPanel(QUOTED);
    editor.commands.selectAll();
    field.toggle("bulletList");
    expect(sent).toHaveLength(1);
    field.setText(QUOTED);
    expect([editor.getHTML(), sent.length]).toEqual([QUOTED, 1]);

    const canvas = await onCanvas(QUOTED);
    await act(async () => {
      canvas.editor().chain().focus().selectAll().toggleBulletList().run();
    });
    await settle(60);
    expect(canvas.sent()).toHaveLength(1);
    await canvas.give(QUOTED);
    expect([canvas.editor().getHTML(), canvas.sent().length]).toEqual([QUOTED, 1]);
  });

  it("is kept from Markdown pasted as text, as a draft of a post has one", () => {
    const { editor } = inPanel("<p></p>");
    editor.commands.setTextSelection(1);
    paste(editor, "Before\n\n> Best **bread**");
    expect(editor.getHTML()).toBe(
      "<p>Before</p><blockquote><p>Best <strong>bread</strong></p></blockquote>",
    );
  });

  it.each([
    ["a web page's", "<p>A</p><blockquote cite='x'><p>Web</p></blockquote>", "<p>A</p><p>Web</p>"],
    [
      "one of bare words",
      "<p>A</p><blockquote>Bare <b>words</b></blockquote>",
      "<p>A</p><p>Bare <strong>words</strong></p>",
    ],
    [
      "an email's, a reply in a reply",
      "<div>Hi</div><blockquote class='gmail_quote'><div>Reply</div><blockquote>Older</blockquote></blockquote>",
      "<p>Hi</p><p>Reply</p><p>Older</p>",
    ],
    [
      "one between bare words",
      "Hi<blockquote>Reply</blockquote>Bye",
      "<p>Hi</p><p>Reply</p><p>Bye</p>",
    ],
    [
      "one with a list",
      "<blockquote>Lead<ul><li>x</li></ul>tail</blockquote>",
      "<p>Lead</p><ul><li><p>x</p></li></ul><p>tail</p>",
    ],
    [
      "one copied from an editor like this, which stays one",
      '<p data-pm-slice="0 0 []">A</p><blockquote><p>Own</p></blockquote>',
      "<p>A</p><blockquote><p>Own</p></blockquote>",
    ],
  ])("pastes %s", (_, pasted, html) => {
    const { editor } = inPanel("<p></p>");
    editor.commands.setTextSelection(1);
    editor.view.pasteHTML(pasted);
    expect(editor.getHTML()).toBe(html);
  });
});
