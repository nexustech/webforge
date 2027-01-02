import { startCompletion } from "@codemirror/autocomplete";
import { forceParsing } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { act, screen, waitFor } from "@testing-library/react";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { beforeAll } from "vitest";

/**
 * Readies CodeMirror for a file's tests (#1223): loads it once, so no test waits on the import, which
 * a busy run can take seconds over, and has the test browser say the selection changed as a real one
 * does. That says so in the middle of CodeMirror setting it, which CodeMirror refuses.
 */
export function readyCodeEditor(): void {
  beforeAll(async () => {
    window.addEventListener("selectionchange", (event) => event.stopImmediatePropagation(), true);
    await import("../code-editor/editor.js");
  }, scaledTestTimeout(60_000));
}

/** The editor in place of the plain box, once it's drawn. */
export async function editorOf(name = "HTML"): Promise<EditorView> {
  return waitFor(
    () => {
      const view = EditorView.findFromDOM(screen.getByRole("textbox", { name }));
      if (view === null) throw new Error("No editor yet");
      return view;
    },
    { timeout: 10_000 },
  );
}

/**
 * Asks for suggestions at `at` in `view`'s code, as Ctrl+Space does. CodeMirror reads the code first,
 * which a busy run can put off: asked before, it suggests for the part it has read.
 */
export function askForSuggestions(view: EditorView, at: number): void {
  act(() => {
    view.focus();
    forceParsing(view, view.state.doc.length, scaledTestTimeout(10_000));
    view.dispatch({ selection: { anchor: at } });
    startCompletion(view);
  });
}

/** Types `text` at the end of `view`'s code, as the person does, before anything is drawn again. */
export function typeUndrawn(view: EditorView, text: string): void {
  const end = view.state.doc.length;
  view.dispatch({
    changes: { from: end, insert: text },
    selection: { anchor: end + text.length },
    userEvent: "input.type",
  });
}

/** {@link typeUndrawn}, and what it changes drawn. */
export const typeCode = (view: EditorView, text: string) => act(() => typeUndrawn(view, text));
