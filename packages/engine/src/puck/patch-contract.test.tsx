// @vitest-environment happy-dom

import { useDragDropManager } from "@dnd-kit/react";
import { type Config, createUsePuck, Puck, type PuckContext, useGetPuck } from "@puckeditor/core";
import { PuckRichText } from "@puckeditor/core/rich-text";
import { getSchema } from "@tiptap/core";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { puckPrivateApi } from "./puck-dom.js";

// Our Puck patch (`patches/@puckeditor__core@<version>.patch`), item by item as ADR 0007 lists
// them, against Puck as it is installed (A9): a Puck upgrade that loses one fails here, by name.
//   1. No whole-page permissions walk when nothing resolves permissions: below.
//   2. No new fields object for an unchanged selected element: below.
//   3. `__private.getZoomConfig` and `setZoomConfig`: below; zooming in puck-engine.test.tsx.
//   4. The zoom re-fits only on a real resize, and keeps a chosen one: puck-engine.test.tsx (#134,
//      #1817).
//   5. Rich text sent as its editor loses focus: rich-text-flush.test.tsx.
//   6. `__private.flushRichText`: below; sending in rich-text-flush.test.tsx (#146).
//   7. The inline rich-text editor loaded with the canvas: rich-text-eager.test.tsx, a file of its
//      own so that no other test has loaded the editor first.
//   8. Whether a zone accepts what's dragged, read by the drag library as it asks: below.
//   9. An element's active zones, read by the drag library as it asks: below.
//  10. The zone under the pointer found through the elements a hit test skips: below; a Table
//      row dragged on the canvas in e2e/app/table.spec.ts (#1144).
//  11. Near a zone's edge, the zone itself when nothing around it takes what is dragged: below; a
//      Heading dropped at the foot of a Footer column in e2e/app/shared-layout.spec.ts (#1393).
//  12. A page wider than the canvas once scaled starts at the canvas's left edge, and a zoom keeps
//      the middle of what was shown: puck-engine.test.tsx; e2e/app/canvas-toolbar.spec.ts (#1829).
//  13. The canvas's loader timer cleared as the canvas unmounts: below (#2781).
//  14. A rich-text editor sends nothing as it mounts: rich-text-library.test.tsx; a version
//      restored while typing in apps/desktop's held-text-list.test.tsx (#2159).
//  15. Puck's rich-text schema by itself, as `@puckeditor/core/rich-text`: below; the editor made of
//      it in text-editor.test.ts (#2853).
//  16. The format toolbar goes with its editor, unless another has the focus: stored-text.test.tsx;
//      what's typed just before, in apps/desktop's held-text-list.test.tsx (#3077).
//  17. In the canvas's frame, an element's outline is over the part of it that shows, and moves
//      with the page's own scroll alone: below; in a Gallery's Row in e2e/app/gallery-row.spec.ts,
//      a hovered one following the row too (#1667).
//  18. Backspace reaches the rich-text editor: quotation.test.tsx; typed in
//      e2e/app/quote.spec.ts (#3094).
//  19. A rich text changed from outside leaves the selection alone: rich-text-in-place.test.tsx
//      (#3183).

/** How many elements the page has: the walk reads each one's config, the patched check none. */
const ELEMENTS = 30;

/**
 * Puck's canvas starts a 500 ms timer as it mounts, and its end re-renders the canvas: each test
 * counts from past it, however slow a loaded machine makes the mount.
 */
const CANVAS_TIMER_MS = 600;

/**
 * Puck records each change in its history 250 ms after the last one (a debounce), and the record
 * publishes to `usePuck`'s selectors once more. A test waits for it, at most this long.
 */
const HISTORY_WAIT_MS = 5000;

/** Lets Puck's effects and deferred dispatches run. */
async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

const usePuck = createUsePuck();

/**
 * Puck on a page of {@link ELEMENTS} headings, with what the test reads of it: how often the
 * heading's `resolvePermissions` is looked up, Puck's API, and how often a store selector runs.
 */
async function mounted() {
  const counts = { permissionLookups: 0, selectorRuns: 0 };
  let getPuck: ReturnType<typeof useGetPuck> | undefined;
  let api: ReturnType<ReturnType<typeof useGetPuck>> | undefined;
  function Probe({ children }: { readonly children: ReactNode }) {
    getPuck = useGetPuck();
    api = getPuck();
    usePuck((state) => {
      counts.selectorRuns += 1;
      return state.appState.data;
    });
    return <>{children}</>;
  }
  const heading = {
    fields: { text: { type: "text" as const } },
    render: ({ text }: { readonly text: string }) => <h2>{text}</h2>,
    // Puck reads it for each element as it resolves permissions: none here.
    get resolvePermissions() {
      counts.permissionLookups += 1;
      return undefined;
    },
  };
  const config = { components: { Heading: heading } } as unknown as Config;
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await act(async () => {
    root.render(
      <Puck
        config={config}
        data={{
          root: { props: {} },
          content: Array.from({ length: ELEMENTS }, (_, n) => ({
            type: "Heading",
            props: { id: `h${n}`, text: `Heading ${n}` },
          })),
        }}
        overrides={{ puck: Probe }}
        iframe={{ enabled: false }}
      />,
    );
  });
  await settle(CANVAS_TIMER_MS);
  /** The id of Puck's latest history record. */
  const lastRecord = () => getPuck?.().history.histories.at(-1)?.id;
  /**
   * Replaces element `index` with new text, as a keystroke in it does, and waits for Puck to record
   * it in its history: its debounced record then counts with this change, never with the next one,
   * however slow a loaded machine makes the wait (#806).
   */
  const replace = async (index: number, text: string) => {
    const before = lastRecord();
    await act(async () => {
      api?.dispatch({
        type: "replace",
        destinationIndex: index,
        destinationZone: "root:default-zone",
        data: { type: "Heading", props: { id: `h${index}`, text } },
      });
    });
    const deadline = performance.now() + HISTORY_WAIT_MS;
    while (lastRecord() === before && performance.now() < deadline) await settle();
    expect(lastRecord()).not.toBe(before);
    await settle();
  };
  const select = async (index: number) => {
    await act(async () => {
      api?.dispatch({
        type: "setUi",
        ui: { itemSelector: { index, zone: "root:default-zone" } },
      });
    });
    await settle();
  };
  const unmount = async () => {
    await act(async () => root.unmount());
    element.remove();
  };
  return { counts, replace, select, unmount, api: () => api };
}

/** What the drag library knows of an element: its collision data, as Puck gives it. */
type DragData = { readonly inDroppableZone: boolean; readonly containsActiveZone: boolean };

/**
 * Puck on a page of a heading and a card whose slot takes only text, with two texts in it: the
 * drag library's manager, and each element's collision data as the library reads it. With
 * `rootTakes`, the page's top level takes only those kinds, as the editor's takes only sections.
 */
async function mountedWithSlot(rootTakes?: readonly string[]) {
  // The drag library's feedback waits for the page's animations, which happy-dom doesn't list.
  document.getAnimations ??= () => [];
  let manager: ReturnType<typeof useDragDropManager> | undefined;
  function Probe({ children }: { readonly children: ReactNode }) {
    manager = useDragDropManager();
    return <>{children}</>;
  }
  const text = { fields: { text: { type: "text" as const } } };
  const config = {
    ...(rootTakes === undefined
      ? {}
      : {
          root: {
            render: ({ puck }: { readonly puck: PuckContext }) =>
              puck.renderDropZone({ zone: "default-zone", allow: [...rootTakes] }),
          },
        }),
    components: {
      Heading: {
        ...text,
        render: ({ text: words }: { readonly text: string }) => <h2>{words}</h2>,
      },
      Text: { ...text, render: ({ text: words }: { readonly text: string }) => <p>{words}</p> },
      Card: {
        fields: { items: { type: "slot", allow: ["Text"] } },
        render: ({ items: Items }: { readonly items: () => ReactNode }) => (
          <div>
            <Items />
          </div>
        ),
      },
    },
  } as unknown as Config;
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await act(async () => {
    root.render(
      <Puck
        config={config}
        data={{
          root: { props: {} },
          content: [
            { type: "Heading", props: { id: "h0", text: "Fresh bread" } },
            {
              type: "Card",
              props: {
                id: "c0",
                items: [
                  { type: "Text", props: { id: "t0", text: "Daily" } },
                  { type: "Text", props: { id: "t1", text: "Weekly" } },
                ],
              },
            },
          ],
        }}
        overrides={{ puck: Probe }}
        iframe={{ enabled: false }}
      />,
    );
  });
  await settle(CANVAS_TIMER_MS);
  const data = (id: string) =>
    manager?.registry.draggables.get(id)?.data as (DragData & Record<string, unknown>) | undefined;
  const unmount = async () => {
    await act(async () => root.unmount());
    element.remove();
  };
  return { data, manager: () => manager, unmount };
}

describe("our Puck patch (ADR 0007, A9)", () => {
  it("1. walks no page for permissions when nothing resolves them", async () => {
    const puck = await mounted();
    const before = puck.counts.permissionLookups;

    await puck.replace(3, "Changed");

    // The patched check reads the config's one heading once; the walk reads it for every element.
    expect(puck.counts.permissionLookups - before).toBeLessThan(ELEMENTS / 2);
    await puck.unmount();
  });

  it("2. publishes no new fields for a selected element whose fields haven't changed", async () => {
    const puck = await mounted();
    await puck.select(0);

    // A change to another element runs the selector as a change does.
    const beforeOther = puck.counts.selectorRuns;
    await puck.replace(5, "Elsewhere");
    const other = puck.counts.selectorRuns - beforeOther;
    // A change to the selected one runs it as often: its fields are the same, so no extra pass.
    const beforeSelected = puck.counts.selectorRuns;
    await puck.replace(0, "Typed");
    const selected = puck.counts.selectorRuns - beforeSelected;

    expect(other).toBeGreaterThan(0);
    expect(selected).toBe(other);
    await puck.unmount();
  });

  it("3 and 6. gives the canvas zoom and the rich-text flush through Puck's private API", async () => {
    const puck = await mounted();

    const api = puckPrivateApi(puck.api());

    expect(typeof api?.getZoomConfig().zoom).toBe("number");
    expect(typeof api?.setZoomConfig).toBe("function");
    expect(api?.flushRichText()).toBe(false);
    await puck.unmount();
  });

  it("8. answers whether a zone accepts what's dragged as the drag library asks (#786)", async () => {
    const puck = await mountedWithSlot();
    const inCard = () => puck.data("t0")?.inDroppableZone;
    // Read when asked, not a prop: a prop flipped at each drag's start and end drew every element
    // of the page again.
    expect(Object.getOwnPropertyDescriptor(puck.data("t0"), "inDroppableZone")?.get).toBeTypeOf(
      "function",
    );
    expect(inCard()).toBe(true);

    // A heading picked up: the card's slot takes only text. The answer is there at once, before
    // React has drawn anything again.
    puck.manager()?.actions.start({ source: "h0", coordinates: { x: 0, y: 0 } });
    expect(inCard()).toBe(false);
    expect(puck.data("c0")?.inDroppableZone).toBe(true);
    await puck.unmount();
  });

  it("9. answers whether an element holds an active zone as the drag library asks (#786)", async () => {
    const puck = await mountedWithSlot();
    // Kept out of React's state: setting it drew every element holding a zone again per drag.
    expect(Object.getOwnPropertyDescriptor(puck.data("c0"), "containsActiveZone")?.get).toBeTypeOf(
      "function",
    );
    expect(puck.data("c0")?.containsActiveZone).toBe(true);
    expect(puck.data("h0")?.containsActiveZone).toBe(false);
    // A heading picked up: the card's slot isn't a place for it, so the card holds no active zone.
    puck.manager()?.actions.start({ source: "h0", coordinates: { x: 0, y: 0 } });
    await settle();
    expect(puck.data("c0")?.containsActiveZone).toBe(false);
    await puck.unmount();
  });

  it("10. finds the zone under the pointer when the browser's hit test skips it (#1144)", async () => {
    const puck = await mountedWithSlot();
    const weekly = [...document.querySelectorAll("p")].find((p) => p.textContent === "Weekly");
    const card = document.querySelector('[data-puck-dnd="c0"]');
    const editor = document.querySelector(".Puck");
    if (weekly === undefined || card === null || editor === null) throw new Error("not drawn");
    // As Chromium hit-tests a table (#1144): the cell, then the element holding the table,
    // skipping the row's wrapper and the table's body, which is the slot's zone. Every box holds
    // the point, as on a real page.
    const hits = [weekly, card, editor];
    const elementsFromPoint = document.elementsFromPoint;
    const box = Element.prototype.getBoundingClientRect;
    document.elementsFromPoint = () => hits;
    Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 1000);
    try {
      puck.manager()?.actions.start({ source: "t0", coordinates: { x: 500, y: 500 } });
      await settle();
      weekly.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 500, clientY: 500 }),
      );
      // Past the plugin's throttle and Puck's debounce of a zone change while dragging.
      await settle(400);

      // The slot's zone is where the text would drop: its elements take part in the drag, and
      // the heading outside it doesn't.
      const droppables = puck.manager()?.registry.droppables;
      expect(droppables?.get("t1")?.disabled).toBe(false);
      expect(droppables?.get("h0")?.disabled).toBe(true);
    } finally {
      document.elementsFromPoint = elementsFromPoint;
      Element.prototype.getBoundingClientRect = box;
      await puck.unmount();
    }
  });

  it("11. drops into the zone under the pointer near its edge when nothing around it takes what's dragged (#1393)", async () => {
    // The page's top level takes only cards, and the card's slot only text, as a Footer's
    // columns take only columns and a column takes elements.
    const puck = await mountedWithSlot(["Card"]);
    const weekly = [...document.querySelectorAll("p")].find((p) => p.textContent === "Weekly");
    const card = document.querySelector('[data-puck-dnd="c0"]');
    const slot = document.querySelector('[data-puck-dropzone="c0:items"]');
    const editor = document.querySelector(".Puck");
    if (weekly === undefined || card === null || slot === null || editor === null) {
      throw new Error("not drawn");
    }
    // The pointer 3 px above the foot of the card's slot and its last text, inside Puck's 6 px
    // margin, where it looks past them to the card and the page: neither takes text.
    const elementsFromPoint = document.elementsFromPoint;
    const box = Element.prototype.getBoundingClientRect;
    document.elementsFromPoint = () => [weekly, card, editor];
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return slot.contains(this) ? new DOMRect(0, 0, 1000, 500) : new DOMRect(0, 0, 1000, 1000);
    };
    try {
      puck.manager()?.actions.start({ source: "t0", coordinates: { x: 500, y: 497 } });
      await settle();
      weekly.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: 500, clientY: 497 }),
      );
      await settle(400);

      // The card's slot is where the text would drop, not nowhere.
      expect(puck.manager()?.registry.droppables.get("t1")?.disabled).toBe(false);
    } finally {
      document.elementsFromPoint = elementsFromPoint;
      Element.prototype.getBoundingClientRect = box;
      await puck.unmount();
    }
  });

  it("13. clears the canvas's loader timer as the canvas unmounts (#2781)", async () => {
    const started = vi.spyOn(globalThis, "setTimeout");
    const cleared = vi.spyOn(globalThis, "clearTimeout");
    try {
      const puck = await mounted();
      // The canvas's timer that shows its loader, found by what it does rather than its delay.
      const loaders = started.mock.calls.flatMap(([handler], index) =>
        String(handler).includes("setShowLoader") ? [started.mock.results[index]?.value] : [],
      );
      // A Puck that renamed or moved the timer records none, and fails here rather than passing.
      expect(loaders.length).toBeGreaterThan(0);

      await puck.unmount();

      // Each is cleared, so none fires after its canvas has gone, where React finds no `window`.
      const clearedIds = cleared.mock.calls.map(([id]) => id);
      for (const loader of loaders) expect(clearedIds).toContain(loader);
    } finally {
      started.mockRestore();
      cleared.mockRestore();
    }
  });

  it("17. outlines what shows of an element, by the page's scroll alone (#1667)", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    const root = createRoot(element);
    let api: ReturnType<ReturnType<typeof useGetPuck>> | undefined;
    function Probe({ children }: { readonly children: ReactNode }) {
      api = useGetPuck()();
      return <>{children}</>;
    }
    let shown: DOMRect | null = new DOMRect(30, 40, 200, 100);
    const config = {
      components: {
        // In a box of its own that scrolls, 70 px along.
        Heading: {
          inline: true,
          render: ({ puck }: { readonly puck: { readonly dragRef: null } }) => (
            <div
              ref={(box) => {
                if (box !== null) box.scrollLeft = 70;
              }}
            >
              <h2 ref={puck.dragRef}>Fresh bread</h2>
            </div>
          ),
        },
      },
    } as unknown as Config;
    const iframe = { enabled: true, waitForStyles: false, webforgeShownBox: () => shown };
    await act(async () => {
      root.render(
        <Puck
          config={config}
          data={{ root: { props: {} }, content: [{ type: "Heading", props: { id: "h0" } }] }}
          overrides={{ puck: Probe }}
          iframe={iframe}
        />,
      );
    });
    await settle(CANVAS_TIMER_MS);
    const frame = element.querySelector("iframe")?.contentDocument;
    if (frame === null || frame === undefined) throw new Error("no frame");
    frame.documentElement.scrollTop = 500;
    const select = async (index: number | null) => {
      await act(async () => {
        const itemSelector = index === null ? null : { index, zone: "root:default-zone" };
        api?.dispatch({ type: "setUi", ui: { itemSelector } });
      });
      await settle(200);
    };
    const style = () => frame.querySelector<HTMLElement>("[data-puck-overlay]")?.style;

    await select(0);
    expect(style()).toMatchObject({ left: "30px", top: "540px", width: "200px", height: "100px" });

    // The selected one is measured again and again, as it may move by itself. A hovered one's outline
    // follows a scroll alone, or the canvas would never rest while the pointer is on it.
    const heading = frame.querySelector("h2");
    if (heading === null) throw new Error("no heading");
    const measured = vi.spyOn(heading, "getBoundingClientRect");
    await settle(400);
    expect(measured).toHaveBeenCalled();
    await select(null);
    await act(async () => {
      heading.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    await settle(200);
    expect(style()).toMatchObject({ left: "30px" });
    measured.mockClear();
    await settle(400);
    expect(measured).not.toHaveBeenCalled();
    shown = new DOMRect(10, 40, 200, 100);
    heading.parentElement?.dispatchEvent(new Event("scroll"));
    await settle(200);
    expect(style()).toMatchObject({ left: "10px" });
    await act(async () => {
      heading.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    });

    // None of it shows: no outline, which would widen the page where it was.
    shown = null;
    await select(null);
    await select(0);
    expect(style()?.display).toBe("none");
    await act(async () => root.unmount());
    element.remove();
  });

  it("15. gives its rich-text schema by itself, on the Tiptap the engine has (#2853)", () => {
    const schema = getSchema([PuckRichText.configure({ heading: false })]);
    expect(schema.nodes).toHaveProperty("bulletList");
    expect(schema.nodes).not.toHaveProperty("heading");
    expect(schema.marks).toHaveProperty("bold");
  });
});
