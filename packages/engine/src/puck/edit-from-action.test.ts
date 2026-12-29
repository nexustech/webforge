import type { Data, PuckAction } from "@puckeditor/core";
import type { NodeDoc, PageDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { editFromAction, type PuckState, selectedNodeId, toPageDoc } from "./edit-from-action.js";

const library: ComponentLibrary = {
  components: {
    Section: {
      label: "Section",
      fields: { content: { kind: "slot", label: "Content" } },
      defaults: {},
      render: () => null,
    },
    Heading: {
      label: "Heading",
      fields: {
        text: { kind: "text", label: "Text" },
        size: { kind: "select", label: "Size", options: [] },
      },
      defaults: {},
      render: () => null,
    },
  },
};

const heading = (id: string, text = id): NodeDoc => ({ type: "Heading", props: { id, text } });

function state(content: NodeDoc[], selected: PuckState["ui"]["itemSelector"] = null): PuckState {
  return { data: { root: { props: {} }, content } as Data, ui: { itemSelector: selected } };
}

const ROOT = "root:default-zone";

describe("editFromAction", () => {
  const before = state([heading("a"), heading("b")]);

  it("ignores actions that leave the page unchanged", () => {
    const action: PuckAction = { type: "setUi", ui: { itemSelector: { index: 0 } } };
    const next = { ...before, ui: { itemSelector: { index: 0 } } };

    expect(editFromAction(action, next, before, library)).toBeNull();
  });

  it("reports an inserted element and the new selection", () => {
    const next = state([heading("a"), heading("new"), heading("b")], { index: 1, zone: ROOT });
    const action: PuckAction = {
      type: "insert",
      componentType: "Heading",
      destinationIndex: 1,
      destinationZone: ROOT,
    };

    expect(editFromAction(action, next, before, library)).toMatchObject({
      kind: "insert",
      nodeId: "new",
      componentType: "Heading",
      field: null,
      selection: "new",
    });
  });

  it("reports moves and reorders as moves, with the moved element selected", () => {
    // Puck's positional selection still points at index 0, now the other element.
    const next = state([heading("b"), heading("a")], { index: 0, zone: ROOT });
    const move: PuckAction = {
      type: "move",
      sourceIndex: 0,
      sourceZone: ROOT,
      destinationIndex: 1,
      destinationZone: ROOT,
    };
    const reorder: PuckAction = {
      type: "reorder",
      sourceIndex: 0,
      destinationIndex: 1,
      destinationZone: ROOT,
    };

    expect(editFromAction(move, next, before, library)).toMatchObject({
      kind: "move",
      nodeId: "a",
      selection: "a",
    });
    expect(editFromAction(reorder, next, before, library)).toMatchObject({ kind: "move" });
  });

  it("reports the copy made by duplicate", () => {
    const next = state([heading("a"), heading("copy", "a"), heading("b")]);
    const action: PuckAction = { type: "duplicate", sourceIndex: 0, sourceZone: ROOT };

    expect(editFromAction(action, next, before, library)).toMatchObject({
      kind: "duplicate",
      nodeId: "copy",
    });
  });

  it("reports the removed element from the previous page", () => {
    const next = state([heading("b")]);
    const action: PuckAction = { type: "remove", index: 0, zone: ROOT };

    expect(editFromAction(action, next, before, library)).toMatchObject({
      kind: "remove",
      nodeId: "a",
      componentType: "Heading",
    });
  });

  it("reports a changed text field as a text edit", () => {
    const changed = heading("a", "New text");
    const next = state([changed, heading("b")]);
    const action: PuckAction = {
      type: "replace",
      destinationIndex: 0,
      destinationZone: ROOT,
      data: changed,
    };

    expect(editFromAction(action, next, before, library)).toMatchObject({
      kind: "text",
      nodeId: "a",
      field: "text",
      patch: { nodeId: "a", field: "text", value: "New text" },
    });
  });

  it("reports a text edit when Puck gives the element's slots new lists of the same (5.39)", () => {
    const inner = heading("i");
    const old: NodeDoc = { type: "Section", props: { id: "s", text: "a", content: [inner] } };
    const empty: NodeDoc = { type: "Section", props: { id: "e", text: "a", content: [] } };
    const changed: NodeDoc = { type: "Section", props: { id: "s", text: "b", content: [inner] } };
    const blank: NodeDoc = { type: "Section", props: { id: "e", text: "b", content: [] } };
    const replace = (data: NodeDoc, index: number): PuckAction => ({
      type: "replace",
      destinationIndex: index,
      destinationZone: ROOT,
      data,
    });

    expect(
      editFromAction(replace(changed, 0), state([changed, empty]), state([old, empty]), library),
    ).toMatchObject({ field: "text", patch: { nodeId: "s", field: "text", value: "b" } });
    expect(
      editFromAction(replace(blank, 1), state([old, blank]), state([old, empty]), library),
    ).toMatchObject({ field: "text", patch: { nodeId: "e", field: "text", value: "b" } });
  });

  it("reports a marked text's edit as the text's when Puck copies the marks before it (#3062)", () => {
    // The marks come first, as in the templates' files.
    const stat = (text: string): NodeDoc => ({
      type: "Heading",
      props: { id: "a", examples: { text: true }, text },
    });
    const edit = editFromAction(
      { type: "replace", destinationIndex: 0, destinationZone: ROOT, data: stat("90") },
      state([stat("90")]),
      state([stat("1,200+")]),
      library,
    );

    expect(edit).toMatchObject({
      kind: "text",
      field: "text",
      patch: { nodeId: "a", field: "text", value: "90" },
    });
  });

  it("reports the field edited after a list whose elements Puck copied, and a list that did change (#1598)", () => {
    const section = (text: string, item: string): NodeDoc => ({
      // The text comes last, as in a section saved before it had one.
      type: "Section",
      props: { id: "s", content: [heading("i", item)], text },
    });
    const edited = (after: NodeDoc) =>
      editFromAction(
        { type: "replace", destinationIndex: 0, destinationZone: ROOT, data: after },
        state([after]),
        state([section("a", "Same")]),
        library,
      );

    expect(edited(section("b", "Same"))).toMatchObject({
      field: "text",
      patch: { nodeId: "s", field: "text", value: "b" },
    });
    const changed = edited(section("a", "Other"));
    expect(changed).toMatchObject({ kind: "props", field: "content" });
    expect(changed).not.toHaveProperty("patch");
  });

  it("records a real change to a section's children as theirs, whole, beside a text's too (#1598)", () => {
    const section = (text: string, content: NodeDoc[]): NodeDoc => ({
      type: "Section",
      props: { id: "s", content, text },
    });
    const items = () => [heading("i"), heading("j")];
    const changes: Readonly<Record<string, NodeDoc[]>> = {
      added: [...items(), heading("k")],
      moved: items().reverse(),
      removed: [heading("i")],
      edited: [heading("i"), heading("j", "Other")],
      "given another setting": [
        heading("i"),
        { type: "Heading", props: { id: "j", text: "j", size: "large" } },
      ],
    };
    for (const [name, content] of Object.entries(changes)) {
      for (const text of ["a", "b"]) {
        const next = state([section(text, content)]);
        const edit = editFromAction(
          {
            type: "replace",
            destinationIndex: 0,
            destinationZone: ROOT,
            data: section(text, content),
          },
          next,
          state([section("a", items())]),
          library,
        );
        // One edit, named for the children, with the page it leaves and no patch, which would
        // write one field of it alone.
        expect(edit, name).toMatchObject({ kind: "props", nodeId: "s", field: "content" });
        expect(edit, name).not.toHaveProperty("patch");
        expect(edit?.page.content, name).toEqual([section(text, content)]);
      }
    }
  });

  it("reports other changed fields as property edits", () => {
    const changed: NodeDoc = { type: "Heading", props: { id: "a", text: "a", size: "large" } };
    const next = state([changed, heading("b")]);
    const action: PuckAction = {
      type: "replace",
      destinationIndex: 0,
      destinationZone: ROOT,
      data: changed,
    };

    expect(editFromAction(action, next, before, library)).toMatchObject({
      kind: "props",
      field: "size",
      patch: { nodeId: "a", field: "size", value: "large" },
    });
  });

  it.each([
    ["two fields", { text: "New", size: "large" }],
    ["a list", { text: ["a", "b"] }],
    ["an object", { text: { html: "<b>a</b>" } }],
    ["a removed field", { text: undefined }],
  ])("leaves out the patch when a replace changes %s", (_, props) => {
    const changed: NodeDoc = { type: "Heading", props: { id: "a", ...props } };
    const next = state([changed, heading("b")]);
    const action: PuckAction = {
      type: "replace",
      destinationIndex: 0,
      destinationZone: ROOT,
      data: changed,
    };

    expect(editFromAction(action, next, before, library)).not.toHaveProperty("patch");
  });

  it("reports patches for elements in nested slots", () => {
    const section = (text: string): NodeDoc => ({
      type: "Section",
      props: { id: "s", content: [heading("a", text)] },
    });
    const changed = heading("a", "Nested");
    const action: PuckAction = {
      type: "replace",
      destinationIndex: 0,
      destinationZone: "s:content",
      data: changed,
    };

    expect(
      editFromAction(action, state([section("Nested")]), state([section("a")]), library),
    ).toMatchObject({ kind: "text", patch: { nodeId: "a", field: "text", value: "Nested" } });
  });

  it("reports page settings changes", () => {
    const next: PuckState = {
      data: { root: { props: { title: "About" } }, content: before.data.content },
      ui: before.ui,
    };
    const action: PuckAction = { type: "replaceRoot", root: { props: { title: "About" } } };

    expect(editFromAction(action, next, before, library)).toMatchObject({
      kind: "root",
      nodeId: null,
      field: "title",
    });
  });

  it("reports unexpected page changes as generic page edits", () => {
    const next = state([heading("a")]);
    const action: PuckAction = { type: "set", state: {} };

    expect(editFromAction(action, next, before, library)).toMatchObject({ kind: "page" });
  });

  it("finds elements in nested slots", () => {
    const section = (content: NodeDoc[]): NodeDoc => ({
      type: "Section",
      props: { id: "s", content },
    });
    const prev = state([section([heading("a")])]);
    const next = state([section([heading("a"), heading("n")])], { index: 1, zone: "s:content" });
    const action: PuckAction = {
      type: "insert",
      componentType: "Heading",
      destinationIndex: 1,
      destinationZone: "s:content",
    };

    expect(editFromAction(action, next, prev, library)).toMatchObject({
      nodeId: "n",
      selection: "n",
    });
  });
});

describe("toPageDoc", () => {
  it("keeps Puck's objects so unchanged parts stay identical", () => {
    const data = { root: { props: { a: 1 } }, content: [heading("a")] } as Data;

    const doc = toPageDoc(data);

    expect(doc.root).toBe(data.root);
    expect(doc.content).toBe(data.content);
  });

  it("fills in missing parts and drops legacy zones", () => {
    const doc: PageDoc = toPageDoc({ zones: {} } as Partial<Data>);

    expect(doc).toEqual({ root: { props: {} }, content: [] });
  });
});

describe("selectedNodeId", () => {
  it("returns null without a selection or for a stale one", () => {
    expect(selectedNodeId(state([heading("a")]))).toBeNull();
    expect(selectedNodeId(state([heading("a")], { index: 5 }))).toBeNull();
  });

  it("defaults to the page's top level", () => {
    expect(selectedNodeId(state([heading("a"), heading("b")], { index: 1 }))).toBe("b");
  });
});
