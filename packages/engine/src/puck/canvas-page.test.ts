import type { AppState, PuckAction } from "@puckeditor/core";
import {
  copiedNodeId,
  type LayoutDoc,
  type NodeDoc,
  type PageDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
} from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { describe, expect, it, vi } from "vitest";
import type { EngineEdit } from "../canvas-engine.js";
import { createCanvasPage } from "./canvas-page.js";
import { createCanvasSelection } from "./canvas-selection.js";
import { createCanvasSync } from "./canvas-sync.js";
import type { PuckApi } from "./engine-support.js";
import { typingPauses } from "./typing-pauses.js";
import { usedRewrites } from "./used-rewrites.js";

const heading = (id: string, text = id): NodeDoc => ({ type: "Heading", props: { id, text } });
const pageOf = (...content: NodeDoc[]): PageDoc => ({ root: { props: {} }, content });
/** A library with a Heading and its text alone. */
const HEADINGS = {
  components: {
    Heading: {
      label: "Heading",
      fields: { text: { kind: "text", label: "Text" } },
      defaults: {},
      render: () => null,
    },
  },
} as ComponentLibrary;
const NO_LAYOUT: LayoutDoc = { header: [], footer: [] };

/** A canvas page on a Puck that records what is dispatched to it, ready unless `ready` is false. */
function canvasPage(ready = true, library: ComponentLibrary | null = null) {
  const sync = createCanvasSync();
  const dispatched: PuckAction[] = [];
  const puck = { current: ready };
  // As the engine's: nothing reaches Puck before it is ready.
  const dispatch = (action: PuckAction) => {
    if (puck.current) sync.apply(() => dispatched.push(action));
  };
  const selection = createCanvasSelection(dispatch, (id) => ({
    zone: "root:default-zone",
    index: Number(id.at(-1)),
  }));
  const editorRevisions = new Map([["a", 2]]);
  const rewrites = usedRewrites();
  const dragKeys = { copy: false, linked: false, pressed: false };
  const page = createCanvasPage({
    sync,
    // Only its presence is used here: Puck is ready.
    puck: () => (puck.current ? ({} as PuckApi) : null),
    dispatch,
    library: () => library,
    slotsOf: () => [],
    selection,
    commands: { edited: vi.fn() },
    pauses: typingPauses(),
    rewrites,
    dragKeys,
    editorRevisions,
    frameDocument: () => null,
  });
  return { page, sync, dispatched, selection, puck, editorRevisions, dragKeys, rewrites };
}

describe("CanvasPage (R8)", () => {
  it("shows a page the app opens, whole, with nothing selected and its editors fresh", () => {
    const { page, dispatched, selection, editorRevisions } = canvasPage();
    selection.report("a");

    page.load({ page: pageOf(heading("a")), layout: NO_LAYOUT, shared: {} });

    expect(dispatched.map((action) => action.type)).toEqual(["setData", "setUi"]);
    expect(selection.current()).toBeNull();
    expect(editorRevisions.size).toBe(0);
  });

  it("puts the shared Header and Footer around the page, as Puck shows it (F-ED-7)", () => {
    const { page } = canvasPage();

    page.load({
      page: pageOf(heading("a")),
      layout: { header: [heading("h")], footer: [heading("f")] },
      shared: {},
    });

    expect(page.composed().content.map((node) => node.props.id)).toEqual(["h", "a", "f"]);
  });

  it("shows an app's change to the page as only what changed, keeping the selection", () => {
    const { page, dispatched, sync, selection } = canvasPage();
    page.load({ page: pageOf(heading("a1"), heading("b2")), layout: NO_LAYOUT, shared: {} });
    selection.select("b2");
    dispatched.length = 0;

    page.apply({
      page: pageOf(heading("a1", "New"), heading("b2")),
      layout: NO_LAYOUT,
      shared: {},
    });

    expect(dispatched.map((action) => action.type)).toEqual(["replace", "setUi"]);
    expect(sync.isShown()).toBe(true);
    expect(selection.current()).toBe("b2");
  });

  it("drops the selection when the app's change removes it", () => {
    const { page, selection } = canvasPage();
    page.load({ page: pageOf(heading("a1"), heading("b2")), layout: NO_LAYOUT, shared: {} });
    selection.select("b2");

    page.apply({ page: pageOf(heading("a1")), layout: NO_LAYOUT, shared: {} });

    expect(selection.current()).toBeNull();
  });

  it("shows nothing for the same docs, or for the echo of an edit being reported", () => {
    const { page, dispatched, sync } = canvasPage();
    const first = { page: pageOf(heading("a1")), layout: NO_LAYOUT, shared: {} };
    page.load(first);
    dispatched.length = 0;

    page.apply({ ...first });
    // The app's own objects for what the canvas shows.
    const echo = structuredClone(first);
    sync.report(() => page.apply(echo));

    expect(dispatched).toEqual([]);
    // Taken over all the same, so the app's next change is recognised.
    expect(page.docs().page).toBe(echo.page);
  });

  it("throws, in a test build, for an echo that isn't what the canvas shows (A24)", () => {
    const { page, dispatched, sync } = canvasPage();
    page.load({ page: pageOf(heading("a1")), layout: NO_LAYOUT, shared: {} });
    dispatched.length = 0;

    const changed = { page: pageOf(heading("a1", "Typed")), layout: NO_LAYOUT, shared: {} };

    expect(() => sync.report(() => page.apply(changed))).toThrow(/took it over \(page\)/);
    expect(dispatched).toEqual([]);
    // A mark gone from an element nobody edited is a change like any other.
    const marked = structuredClone(changed);
    for (const node of marked.page.content) node.props.examples = { text: true };
    page.load(marked);
    expect(() => sync.report(() => page.apply(changed))).toThrow(/took it over \(page\)/);
  });

  it("reports a rewrite's edit as one, and not one typed in after it (#3122)", async () => {
    const { page, rewrites } = canvasPage(true, HEADINGS);
    page.load({ page: pageOf(heading("a0")), layout: NO_LAYOUT, shared: {} });
    const edits: EngineEdit[] = [];
    page.onEdit((edit) => edits.push(edit));
    const state = (text: string) =>
      ({
        data: pageOf(heading("a0", text)),
        ui: { isDragging: false, itemSelector: null },
      }) as unknown as AppState;
    const write = async (from: string, to: string) => {
      const data = heading("a0", to);
      const place = { destinationIndex: 0, destinationZone: "root:default-zone" };
      page.handleAction({ type: "replace", ...place, data }, state(to), state(from));
      await Promise.resolve();
    };

    rewrites.used({ nodeId: "a0", field: "text" });
    await write("a0", "Rewritten");
    await write("Rewritten", "Typed");
    expect(edits.map(({ rewritten }) => rewritten)).toEqual([true, undefined]);
  });

  it("takes over an edit in a linked copy that clears its shared section's mark (#3120)", async () => {
    const { page, sync } = canvasPage(true, HEADINGS);
    const id = "shared-hours" as SharedSectionId;
    const copy: NodeDoc = { type: SHARED_COPY_TYPE, props: { id: "c0", sharedSectionId: id } };
    const docs = (examples?: Record<string, true>) => {
      const section = heading("s");
      if (examples !== undefined) section.props.examples = examples;
      const shared = { [id]: { id, name: "Hours", section } };
      return { page: pageOf(copy), layout: NO_LAYOUT, shared };
    };
    page.load(docs({ text: true }));
    // No edit of it is being reported: its mark gone is a change like any other.
    expect(() => sync.report(() => page.apply(docs()))).toThrow(/took it over \(shared\)/);

    page.load(docs({ text: true }));
    const inCopy = copiedNodeId("c0", "s");
    const shown = (text: string) => {
      const node = heading(inCopy, text);
      node.props.examples = { text: true };
      return node;
    };
    const state = (text: string) =>
      ({
        data: pageOf(shown(text)),
        ui: { isDragging: false, itemSelector: null },
      }) as unknown as AppState;
    const edits: EngineEdit[] = [];
    page.onEdit((edit) => {
      edits.push(edit);
      const cleared = docs();
      cleared.shared[id].section.props.text = "Typed";
      page.apply(cleared);
    });
    const place = { destinationIndex: 0, destinationZone: "root:default-zone" };
    page.handleAction(
      { type: "replace", ...place, data: shown("Typed") },
      state("Typed"),
      state("s"),
    );
    await Promise.resolve();
    expect(edits.map(({ nodeId }) => nodeId)).toEqual([inCopy]);
    expect(page.docs().shared[id]?.section.props).toEqual({ id: "s", text: "Typed" });
  });

  it("waits for Puck to be ready, then shows the latest page whole", () => {
    const { page, dispatched, sync, puck } = canvasPage(false);

    page.apply({ page: pageOf(heading("a1")), layout: NO_LAYOUT, shared: {} });
    expect(dispatched).toEqual([]);
    expect(sync.isShown()).toBe(false);

    puck.current = true;
    page.show();
    expect(dispatched.map((action) => action.type)).toEqual(["setData"]);
    expect(sync.isShown()).toBe(true);
  });

  it("refuses a drop that puts more in a slot than it holds, reporting nothing (2.9)", async () => {
    const item = (id: string): NodeDoc => ({ type: "Item", props: { id } });
    const row = (...items: NodeDoc[]): NodeDoc => ({ type: "Row", props: { id: "row", items } });
    // A Row holds one Item at most, as a Columns holds four Columns.
    const library: ComponentLibrary = {
      components: {
        Row: {
          label: "Row",
          fields: { items: { kind: "slot", label: "Items", allow: ["Item"], max: 1 } },
          defaults: { items: [] },
          render: () => null,
        },
        Item: { label: "Item", place: "child", fields: {}, defaults: {}, render: () => null },
      },
    };
    const { page, dispatched } = canvasPage(true, library);
    page.load({ page: pageOf(row(item("one")), item("two")), layout: NO_LAYOUT, shared: {} });
    const edits: unknown[] = [];
    page.onEdit((edit) => edits.push(edit));
    dispatched.length = 0;
    const state = (content: NodeDoc[]) =>
      ({
        data: { root: { props: {} }, content },
        ui: { isDragging: false },
      }) as unknown as AppState;
    const move = {
      type: "move",
      sourceZone: "root:default-zone",
      sourceIndex: 1,
      destinationZone: "row:items",
      destinationIndex: 1,
    } as PuckAction;

    page.handleAction(
      move,
      state([row(item("one"), item("two"))]),
      state([row(item("one")), item("two")]),
    );
    await Promise.resolve();

    expect(edits).toEqual([]);
    // Puck's view is put back as the page has it.
    expect(dispatched.length).toBeGreaterThan(0);
  });

  it("refuses it on a page with a slot already over its limit elsewhere (#375)", async () => {
    const item = (id: string): NodeDoc => ({ type: "Item", props: { id } });
    const row = (id: string, ...items: NodeDoc[]): NodeDoc => ({
      type: "Row",
      props: { id, items },
    });
    const library: ComponentLibrary = {
      components: {
        Row: {
          label: "Row",
          fields: { items: { kind: "slot", label: "Items", allow: ["Item"], max: 1 } },
          defaults: { items: [] },
          render: () => null,
        },
        Item: { label: "Item", place: "child", fields: {}, defaults: {}, render: () => null },
      },
    };
    // "over" holds two Items, one more than a Row may, as an old file might.
    const before = [row("over", item("o1"), item("o2")), row("row", item("one")), item("two")];
    const { page } = canvasPage(true, library);
    page.load({ page: pageOf(...before), layout: NO_LAYOUT, shared: {} });
    const edits: unknown[] = [];
    page.onEdit((edit) => edits.push(edit));
    const state = (content: NodeDoc[]) =>
      ({
        data: { root: { props: {} }, content },
        ui: { isDragging: false },
      }) as unknown as AppState;
    const move = {
      type: "move",
      sourceZone: "root:default-zone",
      sourceIndex: 2,
      destinationZone: "row:items",
      destinationIndex: 1,
    } as PuckAction;

    page.handleAction(
      move,
      state([row("over", item("o1"), item("o2")), row("row", item("one"), item("two"))]),
      state(before),
    );
    await Promise.resolve();

    expect(edits).toEqual([]);
  });

  it("keeps the selection the app has while a drag is under way, and reports the drop's (#1336)", () => {
    const { page, selection } = canvasPage();
    const content = [heading("a0"), heading("b1")];
    page.load({ page: pageOf(...content), layout: NO_LAYOUT, shared: {} });
    selection.report("a0");
    const reported: (string | null)[] = [];
    selection.onChange((id) => reported.push(id));
    const state = (isDragging: boolean, index: number | null) =>
      ({
        data: { root: { props: {} }, content },
        ui: {
          isDragging,
          itemSelector: index === null ? null : { zone: "root:default-zone", index },
        },
      }) as unknown as AppState;
    const setUi = { type: "setUi", ui: {} } as PuckAction;

    // Puck lets go of the selection as the drag starts: the app keeps it, so what it shows for
    // it (the shared Footer's banner) stays, and the canvas doesn't move under the pointer.
    page.handleAction(setUi, state(true, null), state(false, 0));
    expect(reported).toEqual([]);
    expect(selection.current()).toBe("a0");

    // The drop selects what it placed: reported once the drag is over.
    page.handleAction(setUi, state(false, 1), state(true, null));
    expect(reported).toEqual(["b1"]);
  });

  it("selects the copy a Ctrl/Cmd-drag down the page makes, not what was dragged (#2809)", async () => {
    const library = { components: {} } as unknown as ComponentLibrary;
    const { page, selection, dragKeys } = canvasPage(true, library);
    const [a, b, c] = [heading("a0"), heading("b1"), heading("c2")];
    page.load({ page: pageOf(a, b, c), layout: NO_LAYOUT, shared: {} });
    const state = (content: NodeDoc[], isDragging: boolean) =>
      ({
        data: { root: { props: {} }, content },
        ui: {
          isDragging,
          itemSelector: isDragging ? null : { zone: "root:default-zone", index: 1 },
        },
      }) as unknown as AppState;
    const zone = "root:default-zone";
    const move = {
      type: "move",
      sourceZone: zone,
      sourceIndex: 0,
      destinationZone: zone,
      destinationIndex: 1,
    } as PuckAction;

    // Puck moves it past its neighbour, then selects that place.
    dragKeys.copy = true;
    page.handleAction(move, state([b, a, c], true), state([a, b, c], true));
    page.handleAction(
      { type: "setUi", ui: {} } as PuckAction,
      state([b, a, c], false),
      state([b, a, c], true),
    );
    await Promise.resolve();
    await Promise.resolve();

    const shown = page.composed().content.map((node) => node.props.id);
    expect(shown).toEqual(["a0", "b1", expect.any(String), "c2"]);
    expect(selection.current()).toBe(shown[2]);
  });

  it("selects the linked copy a Ctrl/Cmd+Shift-drag down the page makes (#2809)", async () => {
    const library = { components: {} } as unknown as ComponentLibrary;
    const { page, selection, dragKeys } = canvasPage(true, library);
    const id = "shared-hours" as SharedSectionId;
    const copy: NodeDoc = { type: SHARED_COPY_TYPE, props: { id: "c0", sharedSectionId: id } };
    page.load({
      page: pageOf(copy, heading("b1"), heading("d2")),
      layout: NO_LAYOUT,
      shared: { [id]: { id, name: "Hours", section: heading("s") } },
    });
    const zone = "root:default-zone";
    const [shownCopy, b, d] = page.composed().content as [NodeDoc, NodeDoc, NodeDoc];
    const state = (content: NodeDoc[], isDragging: boolean) =>
      ({
        data: { root: { props: {} }, content },
        ui: { isDragging, itemSelector: isDragging ? null : { zone, index: 1 } },
      }) as unknown as AppState;
    const drop = { sourceZone: zone, sourceIndex: 0, destinationZone: zone, destinationIndex: 1 };

    dragKeys.copy = true;
    dragKeys.linked = true;
    const moved = [b, shownCopy, d];
    page.handleAction(
      { type: "move", ...drop } as PuckAction,
      state(moved, true),
      state([shownCopy, b, d], true),
    );
    page.handleAction(
      { type: "setUi", ui: {} } as PuckAction,
      state(moved, false),
      state(moved, true),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    const shown = page.composed().content.map((node) => node.props.id);
    expect(shown).toHaveLength(4);
    expect(shown[2]).not.toBe(shownCopy.props.id);
    expect(selection.current()).toBe(shown[2]);
  });
});
