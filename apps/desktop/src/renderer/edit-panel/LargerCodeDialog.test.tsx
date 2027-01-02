// @vitest-environment happy-dom
import { startCompletion } from "@codemirror/autocomplete";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EditorLevelProvider, FieldRenderersProvider } from "@webforge/editor-ui";
import { testNode } from "@webforge/model/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { codeAt } from "../editor/editing/code-edit.js";
import { EditPanelHost } from "../editor/editing/EditPanelHost.js";
import { codeField } from "../fields/index.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import {
  editorOf,
  readyCodeEditor,
  typeCode,
  typeUndrawn,
} from "../testing/code-editor.test-helper.js";
import { CODE_FOR_TEST, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { type LargerCode, largerCodeDialog, openLargerCode } from "./LargerCodeDialog.js";

afterEach(cleanup);
readyCodeEditor();

const api = fakePreloadApi();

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
    const renderers = { code: codeField({ ...CODE_FOR_TEST, session, canvas: () => api.canvas }) };
    const request = createDialogRequest<LargerCode>();
    const Larger = largerCodeDialog({ request, session, renderers, flush: vi.fn() });
    render(
      <EditorLevelProvider level="advanced">
        <FieldRenderersProvider renderers={renderers}>
          <EditPanelHost
            session={session}
            flush={vi.fn()}
            onOpenCode={(place, about) => openLargerCode(request, session, place, about)}
          />
        </FieldRenderersProvider>
        <Larger />
      </EditorLevelProvider>,
    );
    const code = (nodeId: string) =>
      codeAt(session, { pageId: site.homePageId, nodeId, name: "code" });
    return { session, code, view: await editorOf() };
  }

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
    typeCode(larger, "bc");
    // Nothing changes until it's saved.
    expect(code("one")).toBe("a");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(code("one")).toBe("abc"));
    expect(session.history.entries().map((each) => each.label)).toEqual([
      "Changed Custom Code HTML",
    ]);
  });

  it("suggests larger what it does in the panel: its own page's anchors", async () => {
    const { session } = await panel();
    act(() =>
      session.edit("props", "Added anchors", (draft) => {
        const [home, other] = Object.values(draft.pages);
        const anchored = (id: string) => testNode("Section", id, { advanced: { anchorId: id } });
        home?.doc.content.push(anchored("hours"));
        other?.doc.content.push(anchored("prices"));
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Open in a Larger Editor…" }));
    await screen.findByRole("dialog", { name: "Custom Code: HTML" });
    const larger = await editorOf();
    typeCode(larger, '<a href="#');
    act(() => {
      larger.focus();
      startCompletion(larger);
    });
    const options = await screen.findAllByRole("option", undefined, { timeout: 10_000 });
    expect(options.map((each) => each.textContent)).toEqual(["hoursSection anchor"]);
  });

  it("stays open with the code, and says so, once its element has gone", async () => {
    const { session } = await panel();
    fireEvent.click(screen.getByRole("button", { name: "Open in a Larger Editor…" }));
    const larger = await editorOf();
    typeCode(larger, "bc");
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
