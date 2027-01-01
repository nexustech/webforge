// @vitest-environment happy-dom
import { Editor, Mark, Node } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Rewrite, rewriteSelection } from "./text-rewrite.js";

// The smallest schema rich text has: paragraphs of text, and bold for formatting.
const Doc = Node.create({ name: "doc", topNode: true, content: "block+" });
const Paragraph = Node.create({
  name: "paragraph",
  group: "block",
  content: "inline*",
  parseHTML: () => [{ tag: "p" }],
  renderHTML: () => ["p", 0],
});
const Text = Node.create({ name: "text", group: "inline" });
const Bold = Mark.create({
  name: "bold",
  parseHTML: () => [{ tag: "strong" }],
  renderHTML: () => ["strong", 0],
});

let editor: Editor | undefined;
afterEach(() => editor?.destroy());

function editorWith(content: string) {
  editor = new Editor({ extensions: [Doc, Paragraph, Text, Bold], content });
  return editor;
}

describe("rewriting selected text (G25a, #873)", () => {
  it("asks with the selection as plain text and puts the accepted text in its place", async () => {
    const editor = editorWith("<p>We are open from nine until five.</p>");
    // "open from nine until five" (the paragraph starts at 1).
    editor.commands.setTextSelection({ from: 8, to: 33 });
    const applying = vi.fn();
    const rewrite = vi.fn<Rewrite>(async () => ({ text: "open 9 to 5", applying }));

    expect(await rewriteSelection(editor, "shorter", rewrite)).toBe(true);
    expect(rewrite).toHaveBeenCalledWith({
      how: "shorter",
      text: "open from nine until five",
      losesFormatting: expect.any(Function),
    });
    expect(editor.getHTML()).toBe("<p>We are open 9 to 5.</p>");
    expect(applying).toHaveBeenCalledOnce();
  });

  it("puts it beside a fixed space at the text's end, which stays (#3204)", async () => {
    const editor = editorWith("<p>Open daily&nbsp;</p>");
    editor.commands.setTextSelection({ from: 1, to: 5 });
    expect(await rewriteSelection(editor, "shorter", async () => ({ text: "Here" }))).toBe(true);
    expect(editor.getHTML()).toBe("<p>Here daily&nbsp;</p>");
  });

  it("says of each suggestion whether it would lose formatting, before anything is put in", async () => {
    const editor = editorWith("<p>First <strong>one</strong>.</p><p>Second one.</p>");
    editor.commands.setTextSelection({ from: 1, to: 7 });
    const loses: boolean[] = [];
    const rewrite: Rewrite = async ({ losesFormatting }) => {
      loses.push(losesFormatting("Number"));
      return undefined;
    };
    await rewriteSelection(editor, "friendlier", rewrite);
    editor.commands.selectAll();
    await rewriteSelection(editor, "friendlier", rewrite);
    expect(loses).toEqual([false, true]);
    expect(editor.getHTML()).toBe("<p>First <strong>one</strong>.</p><p>Second one.</p>");
  });

  it("changes nothing when the person cancels, or when the text changed meanwhile", async () => {
    const editor = editorWith("<p>Open daily.</p>");
    editor.commands.setTextSelection({ from: 1, to: 11 });
    expect(await rewriteSelection(editor, "grammar", async () => undefined)).toBe(false);
    expect(editor.getHTML()).toBe("<p>Open daily.</p>");

    // The app prepares no undo step for a rewrite that doesn't go in (#1049's review).
    const applying = vi.fn();
    const changed = vi.fn();
    const late: Rewrite = async () => {
      editor.commands.insertContentAt(1, "Now ");
      return { text: "Open every day.", applying, changed };
    };
    expect(await rewriteSelection(editor, "grammar", late)).toBe(false);
    expect(editor.getHTML()).toBe("<p>Now Open daily.</p>");
    expect(applying).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("puts it on the words that were selected, wherever the caret is by then", async () => {
    const editor = editorWith("<p>Open daily.</p>");
    editor.commands.setTextSelection({ from: 1, to: 5 });
    await rewriteSelection(editor, "grammar", async () => {
      editor.commands.setTextSelection(11);
      return { text: "Busy" };
    });
    expect(editor.getHTML()).toBe("<p>Busy daily.</p>");
  });

  it("says so when the editor has gone", async () => {
    const editor = editorWith("<p>Open daily.</p>");
    editor.commands.setTextSelection({ from: 1, to: 11 });
    const [applying, changed] = [vi.fn(), vi.fn()];
    const late: Rewrite = async () => {
      editor.destroy();
      return { text: "Open every day.", applying, changed };
    };
    expect(await rewriteSelection(editor, "grammar", late)).toBe(false);
    expect(applying).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledOnce();
  });

  it("asks nothing without text selected", async () => {
    const editor = editorWith("<p>Open daily.</p>");
    editor.commands.setTextSelection(3);
    const rewrite = vi.fn<Rewrite>();
    expect(await rewriteSelection(editor, "shorter", rewrite)).toBe(false);
    expect(rewrite).not.toHaveBeenCalled();
  });
});
