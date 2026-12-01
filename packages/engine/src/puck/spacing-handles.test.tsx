// @vitest-environment happy-dom

import type { Breakpoint } from "@webforge/model";
import { PADDED_COLUMN_CLASS, siteLibrary } from "@webforge/site-components";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldDrag } from "../canvas-engine.js";
import { boxHandleFields, placeGrips, SpacingHandles } from "./spacing-handles.js";

const sectionFields = boxHandleFields(siteLibrary, "Section");

let root: Root;
let host: HTMLDivElement;
let drags: FieldDrag[];
/** The view the canvas shows, as the app writes a drag at. */
let breakpoint: Breakpoint = "desktop";

/** Shows the handles of a Section whose padding is `padding`, drawn with `style` around `inside`. */
function show(padding: unknown, style = "padding: 64px 16px; margin: 0", inside = "") {
  // As Puck draws it: the element inside a wrapper of its own.
  document.body.innerHTML = `<div data-puck-component="s"><section style="${style}">${inside}</section></div>`;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <SpacingHandles
        nodeId="s"
        fields={sectionFields}
        props={{ padding }}
        breakpoint={() => breakpoint}
        onFieldDrag={(drag) => drags.push(drag)}
      />,
    ),
  );
}

const grip = (property: string, side: string) => {
  const found = host.querySelector(`.wf-grip[data-property="${property}"][data-side="${side}"]`);
  if (!(found instanceof HTMLElement)) throw new Error(`no ${property} ${side} grip`);
  return found;
};

/** A pointer event at `y` (and `x`) with `keys` held. */
const pointer = (type: string, y: number, keys: PointerEventInit = {}, x = 0) =>
  new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y, ...keys });

function press(element: HTMLElement, y: number, keys: PointerEventInit = {}, x = 0) {
  act(() => {
    element.dispatchEvent(pointer("pointerdown", y, keys, x));
  });
}
function move(element: HTMLElement, y: number, keys: PointerEventInit = {}, x = 0) {
  act(() => {
    element.dispatchEvent(pointer("pointermove", y, keys, x));
  });
}
function release(element: HTMLElement, y: number) {
  act(() => {
    element.dispatchEvent(pointer("pointerup", y));
  });
}

beforeEach(() => {
  drags = [];
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("spacing handles (1.32)", () => {
  it("gives a grip per side of padding, and margin above and below only", () => {
    show({ top: "m", bottom: "m" });

    expect(
      [...host.querySelectorAll(".wf-grip")].map(
        (each) => `${each.getAttribute("data-property")} ${each.getAttribute("data-side")}`,
      ),
    ).toEqual([
      "padding top",
      "padding right",
      "padding bottom",
      "padding left",
      "margin top",
      "margin bottom",
    ]);
    expect(boxHandleFields(siteLibrary, "Heading").map((field) => field.name)).toEqual(["margin"]);
    expect(boxHandleFields(siteLibrary, "Header")).toEqual([]);
    expect(boxHandleFields(null, "Section")).toEqual([]);
  });

  it("snaps a side to the token nearest where it is dragged, one drag from start to commit", () => {
    show({ top: "m", bottom: "m" });
    const top = grip("padding", "top");

    press(top, 100);
    // 64 px of padding and 40 px further in: Large (96 px) is nearest.
    move(top, 140);
    expect(host.querySelector(".wf-grip-readout")?.textContent).toBe("Space inside Top: L");
    move(top, 141);
    release(top, 141);

    expect(drags).toEqual([
      { phase: "start", nodeId: "s", field: "padding", value: { top: "m", bottom: "m" } },
      { phase: "update", nodeId: "s", field: "padding", value: { top: "l", bottom: "m" } },
      { phase: "commit", nodeId: "s", field: "padding", value: { top: "l", bottom: "m" } },
    ]);
    expect(host.querySelector(".wf-grip-readout")).toBeNull();
  });

  it("grows padding inwards and margin outwards", () => {
    show({}, "padding: 64px 16px; margin: 0");
    const bottom = grip("padding", "bottom");
    // Up, into the section: more padding below.
    press(bottom, 200);
    move(bottom, 160);
    release(bottom, 160);
    const left = grip("padding", "left");
    // Further in from the left edge: 16 px and 20 more, Small (32 px).
    press(left, 0, {}, 10);
    move(left, 0, {}, 30);
    release(left, 0);
    const margin = grip("margin", "bottom");
    // Down, away from the section: 0 px and 70 more, Large (64 px).
    press(margin, 200);
    move(margin, 270);
    release(margin, 270);

    expect(drags.filter((drag) => drag.phase === "commit").map((drag) => drag.value)).toEqual([
      { bottom: "l" },
      { left: "s" },
      { bottom: "l" },
    ]);
  });

  it("sets the side across with Shift, and every side with Ctrl or Cmd as well", () => {
    show({ top: "m", bottom: "m" });
    const top = grip("padding", "top");

    press(top, 100);
    move(top, 100 + 64, { shiftKey: true });
    move(top, 100 + 64, { shiftKey: true, ctrlKey: true });
    move(top, 100 - 64, { shiftKey: true, metaKey: true });
    release(top, 100);

    expect(drags.map((drag) => drag.value)).toEqual([
      { top: "m", bottom: "m" },
      { top: "xl", bottom: "xl" },
      { top: "xl", right: "xl", bottom: "xl", left: "xl" },
      { top: "none", right: "none", bottom: "none", left: "none" },
      { top: "none", right: "none", bottom: "none", left: "none" },
    ]);
  });

  it("sets a side back to the element's own spacing with Alt-click, as one change", () => {
    show({ top: "m", right: "s", bottom: "m" });

    press(grip("padding", "right"), 0, { altKey: true });

    expect(drags).toEqual([
      {
        phase: "start",
        nodeId: "s",
        field: "padding",
        value: { top: "m", right: "s", bottom: "m" },
      },
      { phase: "commit", nodeId: "s", field: "padding", value: { top: "m", bottom: "m" } },
    ]);
  });

  it("cancels a drag with Esc, even with Shift held, and ignores the pointer after it", () => {
    show({ top: "m", bottom: "m" });
    const top = grip("padding", "top");
    press(top, 100);
    move(top, 160, { shiftKey: true });

    const esc = new KeyboardEvent("keydown", {
      key: "Escape",
      shiftKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(esc);
    });
    move(top, 200);
    release(top, 200);

    expect(esc.defaultPrevented).toBe(true);
    expect(drags.map((drag) => drag.phase)).toEqual(["start", "update", "cancel"]);
    expect(drags.at(-1)?.value).toEqual({ top: "m", bottom: "m" });
    expect(host.querySelector(".wf-grip-readout")).toBeNull();
  });

  it("cancels a drag whose grips go, and drags with the main button only", () => {
    show({ top: "m", bottom: "m" });
    const top = grip("padding", "top");
    press(top, 100, { button: 2 });
    expect(drags).toEqual([]);

    press(top, 100);
    move(top, 160);
    act(() => root.unmount());
    const esc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    window.dispatchEvent(esc);

    expect(drags.map((drag) => drag.phase)).toEqual(["start", "update", "cancel"]);
    // Its listeners went with it.
    expect(esc.defaultPrevented).toBe(false);
    root = createRoot(host);
  });

  it("puts the padding grips on a Medium Section's column, which holds its padding (#643)", () => {
    // A band across a 1280 px page, its 896 px column in the middle.
    const rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const [left, right] = this.classList.contains(PADDED_COLUMN_CLASS) ? [192, 1088] : [0, 1280];
      return { left, right, top: 0, bottom: 400, width: right - left, height: 400 } as DOMRect;
    });
    try {
      show(
        { top: "m", bottom: "m" },
        "padding: 0; margin: 0",
        `<div class="${PADDED_COLUMN_CLASS}" style="padding: 64px 16px"></div>`,
      );

      const box = host.querySelector<HTMLElement>(".wf-padding-grips");
      expect([box?.style.top, box?.style.right, box?.style.bottom, box?.style.left]).toEqual([
        "0px",
        "192px",
        "0px",
        "192px",
      ]);
      expect(grip("padding", "left").parentElement).toBe(box);
      expect(grip("margin", "top").parentElement).toBe(host);
      // The column's 64 px and 40 px further in: Large, as for a section that holds its own.
      const top = grip("padding", "top");
      press(top, 100);
      move(top, 140);
      release(top, 140);
      expect(drags.at(-1)?.value).toEqual({ top: "l", bottom: "m" });
    } finally {
      rects.mockRestore();
    }
  });

  it("moves the padding grips to the column the canvas draws after they render (#643)", async () => {
    const rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const [left, right] = this.classList.contains(PADDED_COLUMN_CLASS) ? [192, 1088] : [0, 1280];
      return { left, right, top: 0, bottom: 400, width: right - left, height: 400 } as DOMRect;
    });
    try {
      // Wide: a section that holds its own padding.
      show({ top: "m", bottom: "m" });
      const box = () => host.querySelector<HTMLElement>(".wf-padding-grips")?.style.left;
      expect(box()).toBe("0px");

      // Medium, drawn by the canvas with no new render of the grips, nor a resize of the outline.
      await act(async () => {
        const column = document.createElement("div");
        column.className = PADDED_COLUMN_CLASS;
        document.querySelector("section")?.append(column);
      });

      expect(box()).toBe("192px");
    } finally {
      rects.mockRestore();
    }
  });

  it("keeps the padding grips on the outline's edges for a section that holds its padding", () => {
    show({});
    const box = host.querySelector<HTMLElement>(".wf-padding-grips");
    expect([box?.style.top, box?.style.right, box?.style.bottom, box?.style.left]).toEqual([
      "0px",
      "0px",
      "0px",
      "0px",
    ]);
  });

  /** Lays the section out 100 px in from each side of a 1000 × 1000 page, as happy-dom doesn't. */
  function inMiddleOfPage(): () => void {
    const rects = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(
        () =>
          ({ left: 100, top: 100, right: 900, bottom: 900, width: 800, height: 800 }) as DOMRect,
      );
    const width = vi.spyOn(document.documentElement, "scrollWidth", "get").mockReturnValue(1000);
    const height = vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(1000);
    return () => {
      rects.mockRestore();
      width.mockRestore();
      height.mockRestore();
    };
  }

  it("moves the grips of the sides too thin to hold them outside, where there's room (#1789)", () => {
    const restore = inMiddleOfPage();
    try {
      show({}, "padding: 64px 4px 8px 16px; margin: 0");
      const box = host.querySelector<HTMLElement>(".wf-padding-grips");
      expect(box?.dataset["tight"]?.split(" ").sort()).toEqual(["bottom", "right"]);
      expect(box?.hasAttribute("data-edge")).toBe(false);
      // The room each side's grip has on the page's edge, on every grip, margin grips too.
      expect(grip("margin", "top").style.getPropertyValue("--wf-room-right")).toBe("4px");
    } finally {
      restore();
    }
  });

  it("puts every grip on its edge where the page has no room outside it (#1789, #1821)", () => {
    // happy-dom lays nothing out: the section fills a page of no size.
    show({}, "padding: 64px 4px 8px 16px; margin: 0");
    const box = host.querySelector<HTMLElement>(".wf-padding-grips");
    expect(box?.dataset["edge"]?.split(" ").sort()).toEqual(["bottom", "left", "right", "top"]);
    expect(box?.hasAttribute("data-tight")).toBe(false);
  });

  it("marks no side when every side holds its grip and its target (#1789, #1821)", () => {
    const restore = inMiddleOfPage();
    try {
      show({});
      const box = host.querySelector(".wf-padding-grips");
      expect([box?.hasAttribute("data-tight"), box?.hasAttribute("data-edge")]).toEqual([
        false,
        false,
      ]);
    } finally {
      restore();
    }
  });

  it("measures the padding and the room outside on screen, at the canvas's zoom (#1789, #1821)", () => {
    const padding = { top: 40, right: 24, bottom: 0, left: 16 };
    const room = { top: 600, right: 0, bottom: 60, left: 0 };
    const at = (zoom: number) => placeGrips(padding, room, { top: 600, bottom: 60 }, zoom);
    // 12 px on screen holds a grip: 24 px at 50%, not at 33%. A grip moves outside where the page
    // has room for its 24 px target, onto the edge where it hasn't: here a full-width section's
    // sides, and from 33% the bottom, 60 px above the page's end.
    expect(at(1)).toEqual({
      tight: "bottom",
      // The sides, inside, at the page's edges: their targets go inwards (#1821).
      edge: "right left",
      marginEdge: "",
      rooms: { top: 40, right: 24, bottom: 0, left: 16 },
    });
    expect(at(0.5)).toMatchObject({ tight: "bottom", edge: "right left", marginEdge: "" });
    expect(at(1 / 3)).toMatchObject({ tight: "", edge: "right bottom left", marginEdge: "bottom" });
    expect(at(0.25)).toEqual({
      tight: "top",
      edge: "right bottom left",
      marginEdge: "bottom",
      // The room a grip on the page's edge has: its side's padding on screen.
      rooms: { top: 10, right: 6, bottom: 0, left: 4 },
    });
  });

  it("puts a margin grip on its edge where the page has no room past it: the page's top (#1789)", () => {
    const none = { top: 0, right: 0, bottom: 0, left: 0 };
    const padding = { top: 64, right: 16, bottom: 64, left: 16 };
    expect(placeGrips(padding, none, { top: 0, bottom: 300 }, 1).marginEdge).toBe("top");
    // 60 px above is 20 px on screen at 33%: under the margin grip's 24 px target.
    expect(placeGrips(padding, none, { top: 60, bottom: 300 }, 1 / 3).marginEdge).toBe("top");
    expect(placeGrips(padding, none, { top: 75, bottom: 300 }, 1 / 3).marginEdge).toBe("");
  });

  it("reads the value of the device the canvas shows", () => {
    show({ $responsive: { desktop: { top: "l", bottom: "l" }, mobile: { top: "s" } } });

    press(grip("padding", "left"), 0, { altKey: true });

    expect(drags[0]?.value).toEqual({ top: "l", bottom: "l" });
  });

  it("reads the device the app shows, not the frame's width (2.17 review)", () => {
    // happy-dom's window is Desktop wide; the app shows Mobile (a custom width, say).
    breakpoint = "mobile";
    try {
      show({ $responsive: { desktop: { top: "l", bottom: "l" }, mobile: { top: "s" } } });

      press(grip("padding", "left"), 0, { altKey: true });

      expect(drags[0]?.value).toEqual({ top: "s" });
    } finally {
      breakpoint = "desktop";
    }
  });
});
