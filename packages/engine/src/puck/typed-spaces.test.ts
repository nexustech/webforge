// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { expect, it } from "vitest";
import { panelEditor } from "./text-editor.test-helper.js";

// Several spaces typed in a row are kept as fixed ones (#3204). The canvas's editor has the same
// extensions as the Edit panel's; e2e/app/rich-text-spaces.spec.ts types in both.

/** Types `text` at the selection as the editor reads it from the page: a key at a time, or several. */
function type({ view }: Editor, text: string): void {
  const { from, to } = view.state.selection;
  const insert = () => view.state.tr.insertText(text, from, to);
  if (!view.someProp("handleTextInput", (take) => take(view, from, to, text, insert))) {
    view.dispatch(insert());
  }
}

/** What `had` is once `keys` are typed at `from`, or in place of what's between it and `to`. */
function typed(had: string, keys: readonly string[], from: number, to = from): string {
  const { editor, tiptap } = panelEditor(had);
  tiptap.commands.setTextSelection({ from, to });
  for (const key of keys) type(tiptap, key);
  const html = tiptap.getHTML();
  editor.destroy();
  return html;
}

it("keeps every space typed in a row, in turns with ordinary ones, so a long run can wrap", () => {
  expect(typed("<p>Mon</p>", [..."   9"], 4)).toBe("<p>Mon &nbsp; 9</p>");
  expect(typed("<p>Mon</p>", [..."    9"], 4)).toBe("<p>Mon &nbsp; &nbsp;9</p>");
  // Read in one go, as on a slow computer.
  expect(typed("<p>Mon</p>", ["   9"], 4)).toBe("<p>Mon &nbsp; 9</p>");
  expect(typed("<p>Mon</p>", [..."  "], 4)).toBe("<p>Mon &nbsp;</p>");
});

it("leaves one space after a word an ordinary one, at the end too", () => {
  expect(typed("<p>Mon</p>", [..." to Fri "], 4)).toBe("<p>Mon to Fri </p>");
  expect(typed("<p>Monday</p>", [" "], 4)).toBe("<p>Mon day</p>");
});

it("keeps one typed before a space, or where a line starts", () => {
  expect(typed("<p>Mon 9</p>", [" "], 4)).toBe("<p>Mon&nbsp; 9</p>");
  expect(typed("<p>Mon</p>", [" "], 1)).toBe("<p>&nbsp;Mon</p>");
  expect(typed("<p></p>", [..."  a"], 1)).toBe("<p>&nbsp; a</p>");
  expect(typed("<p>Mon<br>Tue</p>", [" "], 5)).toBe("<p>Mon<br>&nbsp;Tue</p>");
});

it("keeps the formatting of the words it's typed in, and takes the place of those selected", () => {
  expect(typed("<p><strong>Mon 9</strong></p>", [" "], 5)).toBe(
    "<p><strong>Mon &nbsp;9</strong></p>",
  );
  expect(typed("<p>Mon to 9</p>", [" "], 5, 7)).toBe("<p>Mon &nbsp; 9</p>");
});

it("changes no spaces but those typed", () => {
  expect(typed("<p>10&nbsp;am</p>", [" "], 4)).toBe("<p>10&nbsp; am</p>");
  expect(typed("<p>Fri.  Closed</p>", ["!"], 13)).toBe("<p>Fri.  Closed!</p>");
});

it("leaves a space alone while an input method is composing", () => {
  const { editor, tiptap } = panelEditor("<p>Mon </p>");
  tiptap.commands.setTextSelection(5);
  Object.defineProperty(tiptap.view, "composing", { value: true });
  type(tiptap, " ");
  expect(tiptap.getHTML()).toBe("<p>Mon  </p>");
  editor.destroy();
});
