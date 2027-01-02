// @vitest-environment happy-dom
import { forEachDiagnostic } from "@codemirror/lint";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { editorOf, readyCodeEditor } from "../testing/code-editor.test-helper.js";
import { CodeEditor, type CodeEditorProps } from "./CodeEditor.js";

afterEach(cleanup);

readyCodeEditor();

const props: CodeEditorProps = {
  code: "one",
  language: "javascript",
  label: "Script",
  onChange: () => undefined,
  names: () => ({ variables: [], classes: [], ids: [] }),
};

const viewOf = () => editorOf("Script");

describe("CodeEditor (#1223)", () => {
  it("hears the site's changes from when it's drawn until it's gone", async () => {
    let show: (code: string) => void = () => undefined;
    const stop = vi.fn();
    const onChange = vi.fn();
    const follow = (next: (code: string) => void) => {
      show = next;
      // Changed while CodeMirror loaded.
      next("two");
      return stop;
    };
    const { rerender, unmount } = render(
      <CodeEditor {...props} follow={follow} onChange={onChange} />,
    );
    const view = await viewOf();
    expect(view.state.doc.toString()).toBe("two");

    // Older text, drawn again after more came, isn't put back: only what the site says is shown.
    act(() => show("three"));
    rerender(<CodeEditor {...props} follow={follow} onChange={onChange} code="one" />);
    expect(view.state.doc.toString()).toBe("three");
    expect(onChange).not.toHaveBeenCalled();
    act(() => view.dispatch({ changes: { from: 5, insert: "!" } }));
    expect(onChange.mock.calls).toEqual([["three!"]]);

    expect(stop).not.toHaveBeenCalled();
    unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("marks what it's given, asked for before CodeMirror loaded or after", async () => {
    const mark = (from: number, message: string) =>
      [{ from, to: from + 1, severity: "error", message }] as const;
    const { rerender } = render(<CodeEditor {...props} marks={mark(0, "First")} />);
    const view = await viewOf();
    const marked = () => {
      const found: string[] = [];
      forEachDiagnostic(view.state, ({ message }) => found.push(message));
      return found;
    };
    expect(marked()).toEqual(["First"]);

    rerender(<CodeEditor {...props} marks={mark(1, "Second")} />);
    expect(marked()).toEqual(["Second"]);
  });

  it.each(["before", "after"])(
    "puts the caret where it's asked %s CodeMirror loaded, and says so",
    async (when) => {
      const shown = vi.fn();
      const asked = <CodeEditor {...props} caret={{ at: 2 }} onCaretShown={shown} />;
      const { rerender } = render(
        when === "before" ? asked : <CodeEditor {...props} onCaretShown={shown} />,
      );
      const view = await viewOf();
      if (when === "after") {
        expect(shown).not.toHaveBeenCalled();
        rerender(asked);
      }
      expect(view.state.selection.main.head).toBe(2);
      expect(shown).toHaveBeenCalledOnce();
    },
  );

  it("stops hearing that its checks changed once it's gone", async () => {
    const stop = vi.fn();
    const { unmount } = render(<CodeEditor {...props} followChecks={() => stop} />);
    await viewOf();
    expect(stop).not.toHaveBeenCalled();

    unmount();
    expect(stop).toHaveBeenCalledOnce();
  });
});
