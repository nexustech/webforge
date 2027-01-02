// @vitest-environment happy-dom
import { completionStatus, startCompletion } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EditorLevelProvider,
  FieldRenderersProvider,
} from "@webforge/editor-ui";
import { testNode } from "@webforge/model/testing";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../../shared/starter-site.js";
import {
  type LargerCode,
  LargerCodeDialog,
  openLargerCode,
} from "../../edit-panel/LargerCodeDialog.js";
import { codeAt } from "../../editor/editing/code-edit.js";
import { EditPanelHost } from "../../editor/editing/EditPanelHost.js";
import { createDialogRequest } from "../../shell/dialog-request.js";
import { CODE_FOR_TEST, sessionWith } from "../../testing/fixtures.js";
import { fakePreloadApi } from "../../testing/preload.js";
import { CodeField } from "./CodeField.js";
import { codeField } from "./field.js";

afterEach(cleanup);

// Loaded once here, so no test waits on the import, which a busy run can take seconds over.
beforeAll(async () => {
  await import("../../code-editor/editor.js");
}, scaledTestTimeout(60_000));

// The test browser says the selection changed in the middle of CodeMirror setting it, which CodeMirror
// refuses; a real one says so afterwards. Here it only ever changes from the editor's own state.
beforeAll(() => {
  window.addEventListener("selectionchange", (event) => event.stopImmediatePropagation(), true);
});

const api = fakePreloadApi();
const sourceOf = (session = sessionWith()) => ({
  ...CODE_FOR_TEST,
  session,
  canvas: () => api.canvas,
});

/** The editor in place of the plain box, once it's drawn. */
async function editorOf(name = "HTML"): Promise<EditorView> {
  return waitFor(
    () => {
      const view = EditorView.findFromDOM(screen.getByRole("textbox", { name }));
      if (view === null) throw new Error("No editor yet");
      return view;
    },
    { timeout: 10_000 },
  );
}

/** Types `text` at the end of `view`'s code, as the person does. */
const type = (view: EditorView, text: string) =>
  act(() => {
    const end = view.state.doc.length;
    view.dispatch({
      changes: { from: end, insert: text },
      selection: { anchor: end + text.length },
      userEvent: "input.type",
    });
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
  it("is a plain box in Simple mode, which reports what is typed and that the person is done", () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(<Field level="simple" onChange={onChange} onCommit={onCommit} />);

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
    type(own, "b");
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
    type(windows, "b");
    expect(
      fireEvent.keyDown(windows.contentDOM, { key: "z", code: "KeyZ", keyCode: 90, ctrlKey: true }),
    ).toBe(true);
    expect(windows.state.doc.toString()).toBe("ab");
  });

  it("writes the first problem under the box with its line, an unclosed tag's once its line is left", async () => {
    render(<Field value={"<p>One</p>\n"} />);
    const view = await editorOf();
    act(() => view.focus());
    type(view, "<div>");
    // Longer than the editor waits to check.
    await act(() => new Promise((done) => setTimeout(done, 1_200)));
    expect(screen.getByRole("status").textContent).toBe("");

    act(() => view.dispatch({ selection: { anchor: 0 } }));
    await waitFor(
      () =>
        expect(screen.getByRole("status").textContent).toBe(
          "Line 2: This <div> isn't closed in this code.",
        ),
      { timeout: 10_000 },
    );
    expect(view.contentDOM.getAttribute("aria-describedby")).toBe("field-problem");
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
    act(() => {
      view.focus();
      view.dispatch({ selection: { anchor: 1 } });
      startCompletion(view);
    });
    await waitFor(() => expect(completionStatus(view.state)).toBe("active"), { timeout: 10_000 });
    await waitFor(() => expect(screen.getByRole("listbox")).toBeTruthy(), { timeout: 10_000 });

    fireEvent.keyDown(view.contentDOM, { key: "Escape" });
    expect(completionStatus(view.state)).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.keyDown(view.contentDOM, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("the Edit panel's code field (#1223)", () => {
  /** The Edit panel on Custom Code `one`, with `two` beside it, and the larger editor. */
  async function panel() {
    const site = starterSite();
    site.pages[site.homePageId]?.doc.content.push(
      testNode("CustomCode", "one", { code: "a" }),
      testNode("CustomCode", "two", { code: "two" }),
    );
    const session = sessionWith(site);
    session.select("one");
    const renderers = { code: codeField(sourceOf(session)) };
    const request = createDialogRequest<LargerCode>();
    render(
      <EditorLevelProvider level="advanced">
        <FieldRenderersProvider renderers={renderers}>
          <EditPanelHost
            session={session}
            flush={vi.fn()}
            onOpenCode={(place, names) => openLargerCode(request, session, place, names)}
          />
        </FieldRenderersProvider>
        <LargerCodeDialog
          request={request}
          session={session}
          renderers={renderers}
          flush={vi.fn()}
        />
      </EditorLevelProvider>,
    );
    const code = (nodeId: string) =>
      codeAt(session, { pageId: site.homePageId, nodeId, name: "code" });
    return { session, code, view: await editorOf() };
  }

  /** What's typed in one go, before the panel is drawn again. */
  const typeUndrawn = (view: EditorView, text: string) => {
    const end = view.state.doc.length;
    view.dispatch({
      changes: { from: end, insert: text },
      selection: { anchor: end + text.length },
    });
  };

  it("shows an Undo back to a text it reported before, though it was typed twice", async () => {
    const { session, code, view } = await panel();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      act(() => {
        typeUndrawn(view, "b");
        vi.setSystemTime(Date.now() + 5_000);
        view.dispatch({ changes: { from: 1, to: 2 } });
        vi.setSystemTime(Date.now() + 5_000);
        typeUndrawn(view, "b");
      });
      expect(code("one")).toBe("ab");
      act(() => void session.history.undo());
    } finally {
      vi.useRealTimers();
    }
    expect(view.state.doc.toString()).toBe("a");
    expect(code("one")).toBe("a");
  });

  it("keeps an Undo, and a letter typed straight after it, before anything is drawn", async () => {
    const { session, code, view } = await panel();
    act(() => {
      typeUndrawn(view, "bcd");
      session.history.undo();
      typeUndrawn(view, "!");
    });
    expect(view.state.doc.toString()).toBe("a!");
    expect(code("one")).toBe("a!");
  });

  it("never mixes two elements' code as another is chosen", async () => {
    const { session, code, view } = await panel();
    act(() => {
      session.select("two");
      // Typed before the panel has drawn the second element.
      typeUndrawn(view, "!");
    });
    const second = await waitFor(async () => {
      const shown = await editorOf();
      expect(shown).not.toBe(view);
      return shown;
    });
    expect(second.state.doc.toString()).toBe("two");
    expect(code("one")).toBe("a!");
    expect(code("two")).toBe("two");

    act(() => void session.history.undo());
    expect(code("one")).toBe("a");
    expect(code("two")).toBe("two");
  });

  it("opens larger, and saves there as one step", async () => {
    const { session, code } = await panel();
    fireEvent.click(screen.getByRole("button", { name: "Open in a Larger Editor…" }));
    await screen.findByRole("dialog", { name: "Custom Code: HTML" });
    const larger = await editorOf();
    expect(larger.state.doc.toString()).toBe("a");
    type(larger, "bc");
    // Nothing changes until it's saved.
    expect(code("one")).toBe("a");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(code("one")).toBe("abc"));
    expect(session.history.entries().map((each) => each.label)).toEqual([
      "Changed Custom Code HTML",
    ]);
  });

  it("stays open with the code, and says so, once its element has gone", async () => {
    const { session } = await panel();
    fireEvent.click(screen.getByRole("button", { name: "Open in a Larger Editor…" }));
    const larger = await editorOf();
    type(larger, "bc");
    act(() =>
      session.edit("remove", "Deleted", (draft) => {
        const home = draft.pages[draft.homePageId];
        if (home !== undefined) home.doc.content = [];
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/This element isn't on your site any more/)).toBeTruthy();
    expect(larger.state.doc.toString()).toBe("abc");
    expect(session.history.entries().map((each) => each.label)).toEqual(["Deleted"]);
  });
});
