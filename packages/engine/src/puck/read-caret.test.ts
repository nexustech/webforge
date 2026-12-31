// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { richTextField } from "./rich-text.js";
import { RICH_TEXT_EXTENSIONS } from "./rich-text-options.js";
import type { TextEditor } from "./text-editor.js";
import { panelEditor, placeIn } from "./text-editor.test-helper.js";

// The browser's caret read before the editor uses the one it knows (#3079, #3094). In the app, with
// real keys: e2e/app/read-caret.spec.ts.

const made: TextEditor[] = [];
let listening = new AbortController();
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  listening.abort();
  listening = new AbortController();
  for (const editor of made.splice(0)) editor.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
});

function editing(text = "<p>First words</p><p>Second words</p>") {
  const panel = panelEditor(text);
  made.push(panel.editor);
  panel.box.focus();
  vi.runAllTimers();
  return panel;
}

/** Moves the browser's caret to the start of `words`, as a click or End does, telling nobody. */
function moveCaret(tiptap: Editor, words: string): number {
  const place = placeIn(tiptap.state.doc, words);
  const { node, offset } = tiptap.view.domAtPos(place);
  const quiet = (event: Event) => event.stopImmediatePropagation();
  window.addEventListener("selectionchange", quiet, true);
  document.getSelection()?.collapse(node, offset);
  window.removeEventListener("selectionchange", quiet, true);
  return place;
}

/** Hears each notice of a caret move sent in `doc`, until the test ends. */
function noticesIn(doc: Document) {
  const told = vi.fn();
  doc.addEventListener("selectionchange", told, { signal: listening.signal });
  return told;
}

const key = (init: KeyboardEventInit & { keyCode?: number }) =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

describe("the caret read before it's used", () => {
  it("is in both editors of rich text", () => {
    expect(RICH_TEXT_EXTENSIONS.map(({ name }) => name)).toContain("webforgeReadCaret");
    expect(richTextField("Text", true).tiptap?.extensions).toEqual(
      expect.arrayContaining(RICH_TEXT_EXTENSIONS),
    );
  });

  it.each<[string, () => Event]>([
    ["a key", () => key({ key: "F13" })],
    ["a cut", () => new ClipboardEvent("cut", { bubbles: true, cancelable: true })],
    ["a copy", () => new ClipboardEvent("copy", { bubbles: true, cancelable: true })],
    ["a paste", () => new ClipboardEvent("paste", { bubbles: true, cancelable: true })],
  ])("is read before %s", (_what, event) => {
    const { box, tiptap } = editing();
    const place = moveCaret(tiptap, "Second");
    expect(tiptap.state.selection.from).not.toBe(place);
    box.dispatchEvent(event());
    expect(tiptap.state.selection.from).toBe(place);
  });

  /** Presses the mouse on something else in `doc`, as on a format button. */
  const press = (doc: Document) =>
    doc.body
      .appendChild(doc.createElement("button"))
      .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));

  it("is read as the mouse goes down beside the text, while the text has the focus", () => {
    const { editor, box, tiptap } = editing();
    const place = moveCaret(tiptap, "Second");
    press(document);
    expect(tiptap.state.selection.from).toBe(place);
    // Its plugins made again, as Tiptap does when one is added: it still has the focus.
    tiptap.registerPlugin(new Plugin({}));
    const next = moveCaret(tiptap, "words");
    press(document);
    expect(tiptap.state.selection.from).toBe(next);

    const told = noticesIn(document);
    box.blur();
    press(document);
    expect(told).not.toHaveBeenCalled();

    box.focus();
    const removed = vi.spyOn(document, "removeEventListener");
    editor.destroy();
    expect(removed).toHaveBeenCalledWith("pointerdown", expect.any(Function), true);
    removed.mockRestore();
  });

  it("is read as the mouse goes down in the document the text was moved to, the canvas's page", () => {
    const { box } = editing();
    box.blur();
    const page = document.implementation.createHTMLDocument();
    page.body.append(page.adoptNode(box));
    const told = noticesIn(page);
    box.dispatchEvent(new FocusEvent("focus"));
    press(page);
    expect(told).toHaveBeenCalledOnce();
  });

  it("is read as Tab leaves the Edit panel's text for its buttons", () => {
    const { editor, box, tiptap } = editing();
    editor.setBox({ id: "field" }, true);
    const place = moveCaret(tiptap, "Second");
    box.dispatchEvent(key({ key: "Tab", keyCode: 9 }));
    expect(tiptap.state.selection.from).toBe(place);
    expect(tiptap.getHTML()).toBe("<p>First words</p><p>Second words</p>");
  });

  it("splits the text at the caret with Enter", () => {
    const { box, tiptap } = editing();
    moveCaret(tiptap, "words");
    box.dispatchEvent(key({ key: "Enter", keyCode: 13 }));
    expect(tiptap.getHTML()).toBe("<p>First </p><p>words</p><p>Second words</p>");
  });

  it("stays where it was moved to just after the focus, when the editor's own timer runs", async () => {
    const { box, tiptap } = editing();
    // What the editor noted of its own drawing: left waiting, it reads the caret as well.
    await vi.runAllTimersAsync();
    box.blur();
    await vi.runAllTimersAsync();
    box.focus();
    // This extension's and the library's.
    expect(vi.getTimerCount()).toBe(2);
    const place = moveCaret(tiptap, "Second");
    vi.advanceTimersByTime(19);
    expect(tiptap.state.selection.from).not.toBe(place);
    vi.advanceTimersByTime(1);
    expect(tiptap.state.selection.from).toBe(place);
    expect(tiptap.view.posAtDOM(document.getSelection()?.focusNode ?? box, 0)).toBe(place);
  });

  it("stays where it was moved to after a second focus, when the first one's timer runs", async () => {
    const { box, tiptap } = editing();
    await vi.runAllTimersAsync();
    box.blur();
    await vi.runAllTimersAsync();
    box.focus();
    box.blur();
    vi.advanceTimersByTime(5);
    box.focus();
    const place = moveCaret(tiptap, "Second");
    vi.advanceTimersByTime(15);
    expect(tiptap.state.selection.from).toBe(place);
    expect(tiptap.view.posAtDOM(document.getSelection()?.focusNode ?? box, 0)).toBe(place);
  });

  it("keeps a format chosen with nothing selected for the words typed next", () => {
    const { editor, box, tiptap } = editing();
    moveCaret(tiptap, "words");
    press(document);
    editor.toggle("bold");
    // Typing: its key reads the caret, then the browser's words go in.
    box.dispatchEvent(key({ key: "n" }));
    expect(tiptap.state.storedMarks?.map(({ type }) => type.name)).toEqual(["bold"]);
    tiptap.view.dispatch(tiptap.state.tr.insertText("new "));
    expect(tiptap.getHTML()).toBe("<p>First <strong>new </strong>words</p><p>Second words</p>");
  });

  it("is left alone while an input method composes, by its keys and by the focus", () => {
    const { box, tiptap } = editing();
    box.blur();
    box.focus();
    const place = moveCaret(tiptap, "Second");
    box.dispatchEvent(key({ key: "Process", keyCode: 229 }));
    box.dispatchEvent(key({ key: "n", isComposing: true }));
    expect(tiptap.state.selection.from).not.toBe(place);

    const told = noticesIn(document);
    const composing = vi.spyOn(tiptap.view, "composing", "get").mockReturnValue(true);
    box.dispatchEvent(key({ key: "Enter" }));
    vi.advanceTimersByTime(20);
    expect(told).not.toHaveBeenCalled();
    composing.mockRestore();
  });

  it("is never read once the editor is gone, or once the focus has moved on", () => {
    const { editor, box } = editing();
    const told = noticesIn(document);
    box.blur();
    box.focus();
    box.blur();
    vi.advanceTimersByTime(20);
    expect(told).not.toHaveBeenCalled();
    box.focus();
    const waiting = vi.getTimerCount();
    editor.destroy();
    expect(vi.getTimerCount()).toBeLessThan(waiting);
    vi.advanceTimersByTime(20);
    expect(told).not.toHaveBeenCalled();
  });

  it("is read in the editor with the focus alone, of two in the panel", () => {
    const first = editing();
    first.tiptap.commands.setTextSelection(4);
    const second = editing();
    const place = moveCaret(second.tiptap, "Second");
    second.box.dispatchEvent(key({ key: "Enter", keyCode: 13 }));
    expect(second.tiptap.state.selection.from).toBe(place + 2);
    expect(first.tiptap.state.selection.from).toBe(4);
    expect(first.sent).toEqual([]);
  });
});
