// @vitest-environment happy-dom
import { completionStatus } from "@codemirror/autocomplete";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EditorLevelProvider,
} from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import {
  askForSuggestions,
  editorOf,
  readyCodeEditor,
  typeCode,
} from "../../testing/code-editor.test-helper.js";
import { CODE_FOR_TEST, sessionWith } from "../../testing/fixtures.js";
import { fakePreloadApi } from "../../testing/preload.js";
import { CodeField } from "./CodeField.js";

afterEach(cleanup);

readyCodeEditor();

const api = fakePreloadApi();
const sourceOf = (session = sessionWith()) => ({
  ...CODE_FOR_TEST,
  session,
  canvas: () => api.canvas,
});

/** A code field by itself, as a form draws it. */
function Field(
  props: Partial<Parameters<typeof CodeField>[0]> & { readonly level?: "simple" | "advanced" },
) {
  const { level = "advanced", ...rest } = props;
  return (
    <EditorLevelProvider level={level}>
      <span id="label">HTML</span>
      <CodeField
        id="field"
        labelId="label"
        field={{ kind: "code", label: "HTML", language: "html" }}
        value=""
        onChange={vi.fn()}
        onCommit={vi.fn()}
        source={sourceOf()}
        {...(rest as object)}
      />
    </EditorLevelProvider>
  );
}

describe("CodeField (#1223)", () => {
  it("is a plain box in Simple mode, which reports what is typed and that the person is done", async () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(<Field level="simple" onChange={onChange} onCommit={onCommit} />);

    // Long enough for the editor, which has loaded already, to have taken its place.
    await act(() => new Promise((done) => setTimeout(done, 200)));
    const box = screen.getByRole("textbox", { name: "HTML" });
    expect(box.tagName).toBe("TEXTAREA");
    fireEvent.change(box, { target: { value: "new" } });
    fireEvent.blur(box);
    expect(onChange).toHaveBeenCalledWith("new");
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("takes over the plain box's text, selection and focus, without saying the person has left", async () => {
    const onCommit = vi.fn();
    render(<Field value="<p>Hello</p>" onCommit={onCommit} />);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "HTML" });
    expect(box.tagName).toBe("TEXTAREA");
    box.focus();
    box.setSelectionRange(3, 8);

    const view = await editorOf();
    expect(view.state.doc.toString()).toBe("<p>Hello</p>");
    expect(view.hasFocus).toBe(true);
    expect([view.state.selection.main.from, view.state.selection.main.to]).toEqual([3, 8]);
    expect(document.querySelector("textarea")).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("leaves the plain box until a word being composed in it is finished", async () => {
    render(<Field value="a" />);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "HTML" });
    fireEvent.compositionStart(box);
    // Long enough for the editor, which has loaded already, to have taken its place.
    await act(() => new Promise((done) => setTimeout(done, 200)));
    expect(box.isConnected).toBe(true);

    box.value = "aに";
    fireEvent.compositionEnd(box);
    expect((await editorOf()).state.doc.toString()).toBe("aに");
  });

  it("swaps the plain box for the editor at once, never with both on the page", async () => {
    const shown: number[] = [];
    const seen = new MutationObserver(() => {
      shown.push(document.querySelectorAll('textarea, [role="textbox"]').length);
    });
    seen.observe(document.body, { childList: true, subtree: true });
    render(<Field value="<p>" />);
    await editorOf();
    await waitFor(() => expect(document.querySelector("textarea")).toBeNull());
    seen.disconnect();
    expect(new Set(shown)).toEqual(new Set([1]));
  });

  it("focuses its box from a click on its label", async () => {
    render(<Field />);
    const view = await editorOf();
    await waitFor(() => {
      fireEvent.click(screen.getByText("HTML"));
      expect(view.hasFocus).toBe(true);
    });
  });

  it("has an Undo of its own in a form, and the window's where it follows the site", async () => {
    const { unmount } = render(<Field value="a" />);
    const own = await editorOf();
    typeCode(own, "b");
    fireEvent.keyDown(own.contentDOM, { key: "z", code: "KeyZ", keyCode: 90, ctrlKey: true });
    expect(own.state.doc.toString()).toBe("a");
    unmount();

    render(
      <Field
        field={{ kind: "code", label: "HTML", language: "html", follow: () => () => undefined }}
        value="a"
      />,
    );
    const windows = await editorOf();
    typeCode(windows, "b");
    expect(
      fireEvent.keyDown(windows.contentDOM, { key: "z", code: "KeyZ", keyCode: 90, ctrlKey: true }),
    ).toBe(true);
    expect(windows.state.doc.toString()).toBe("ab");
  });

  it("writes the first problem under the box with its line, an unclosed tag's once its line is left", async () => {
    render(<Field value={"<p>One</p>\n"} />);
    const view = await editorOf();
    act(() => view.focus());
    typeCode(view, "<div>");
    // Longer than the editor waits to check.
    await act(() => new Promise((done) => setTimeout(done, 1_200)));
    expect(screen.getByRole("status").textContent).toBe("");

    act(() => view.dispatch({ selection: { anchor: 0 } }));
    await waitFor(
      () => {
        expect(screen.getByRole("status").textContent).toBe(
          "Line 2: This <div> isn't closed in this code, or is closed in the wrong place.",
        );
        // The editor is given it just after the words are drawn.
        expect(view.contentDOM.getAttribute("aria-describedby")).toBe("field-problem");
      },
      { timeout: 10_000 },
    );
  });

  it("writes the most serious problem under the box, not the first hint", async () => {
    const code = ".nowhere { color: red }\na { background: url(https://example.com/a.png) }";
    render(<Field value={code} field={{ kind: "code", label: "HTML", language: "css" }} />);
    await editorOf();
    await waitFor(
      () => expect(document.querySelectorAll(".cm-lintRange").length).toBeGreaterThan(1),
      { timeout: 10_000 },
    );
    expect(screen.getByRole("status").textContent).toMatch(/^Line 2: A file from another website/);
  });

  it("takes a file's mark away as its address is allowed in the form, unless the list isn't the owner's", async () => {
    const code = '<script src="https://cdn.example.com/a.js"></script>';
    const field = { kind: "code", label: "HTML", language: "html" } as const;
    const allow = { ...field, allowed: ["https://cdn.example.com/"] };
    const source = sourceOf();
    const { rerender, unmount } = render(
      <Field value={code} field={{ ...field, allowed: [] }} source={source} />,
    );
    await editorOf();
    const marked = (is: boolean) =>
      waitFor(() => expect(screen.getByRole("status").textContent !== "").toBe(is), {
        timeout: 10_000,
      });
    await marked(true);
    // Past any check still to come by itself.
    await act(() => new Promise((done) => setTimeout(done, 1_500)));
    rerender(<Field value={code} field={allow} source={source} />);
    await marked(false);
    unmount();

    const theirs = { ...source, allowListConfirmed: createStore(() => false) };
    render(<Field value={code} field={allow} source={theirs} />);
    await editorOf();
    await marked(true);
  });

  it("closes its suggestions with Escape, and only then the dialog it's in", async () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>Code</DialogTitle>
          <DialogDescription>Yours.</DialogDescription>
          <Field value="<" />
        </DialogContent>
      </Dialog>,
    );
    const view = await editorOf();
    askForSuggestions(view, 1);
    await waitFor(() => expect(completionStatus(view.state)).toBe("active"), { timeout: 10_000 });
    await waitFor(() => expect(screen.getByRole("listbox")).toBeTruthy(), { timeout: 10_000 });

    const heard = vi.fn();
    document.addEventListener("keydown", heard, { once: true });
    fireEvent.keyDown(view.contentDOM, { key: "Escape" });
    expect(completionStatus(view.state)).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    // Nothing else hears it, such as what leaves an element with Escape.
    expect(heard).not.toHaveBeenCalled();
    fireEvent.keyDown(view.contentDOM, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
