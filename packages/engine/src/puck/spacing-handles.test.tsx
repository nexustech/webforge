// @vitest-environment happy-dom

import { type Breakpoint, PADDED_COLUMN_CLASS } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import fc from "fast-check";
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldDrag, GripPicker } from "../canvas-engine.js";
import { GRIPS_HELD } from "./puck-dom.js";
import {
  ADD_ON_EDGE,
  boxHandleFields,
  firstClearAlong,
  gripShift,
  pageSize,
  placeAdd,
  placeGrips,
  SpacingHandles,
  sideBand,
  useAddPlace,
} from "./spacing-handles.js";
import { OPTION_ATTRIBUTES } from "./view-attributes.js";

const sectionFields = boxHandleFields(siteLibrary, "Section");

let root: Root;
let host: HTMLDivElement;
let drags: FieldDrag[];
/** The pickers the grips asked for (#1830). */
let pickers: GripPicker[];
/** The view the canvas shows, as the app writes a drag at. */
let breakpoint: Breakpoint = "desktop";

/** Shows the handles of a Section whose padding is `padding`, drawn with `style` around `inside`. */
function show(
  padding: unknown,
  style = "padding: 64px 16px; margin: 0",
  inside = "",
  inRootZone = false,
) {
  // As Puck draws it: the element inside a wrapper of its own, on a page in Puck's root drop zone.
  const section = `<div data-puck-component="s"><section style="${style}">${inside}</section></div>`;
  document.body.innerHTML = inRootZone
    ? `<div data-puck-dropzone="root:default-zone">${section}</div>`
    : section;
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
        onGripPicker={(picker) => pickers.push(picker)}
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
  pickers = [];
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

  it("keeps a side's px until a drag reaches a size, then snaps (C4a, #1943's review)", () => {
    show({ top: 13, bottom: "m" }, "padding: 13px 16px 64px; margin: 0");
    const top = grip("padding", "top");

    press(top, 100);
    // 10 px in: 23 px, short of Small (32 px). The px stay.
    move(top, 110);
    expect(host.querySelector(".wf-grip-readout")?.textContent).toBe("Space inside Top: Custom");
    // 19 px in: 32 px, Small's.
    move(top, 119);
    expect(host.querySelector(".wf-grip-readout")?.textContent).toBe("Space inside Top: S");
    // Back short of it: the px again. Then out to None's 0 px.
    move(top, 105);
    move(top, 87);
    release(top, 87);

    expect(drags).toEqual([
      { phase: "start", nodeId: "s", field: "padding", value: { top: 13, bottom: "m" } },
      { phase: "update", nodeId: "s", field: "padding", value: { top: "s", bottom: "m" } },
      { phase: "update", nodeId: "s", field: "padding", value: { top: 13, bottom: "m" } },
      { phase: "update", nodeId: "s", field: "padding", value: { top: "none", bottom: "m" } },
      { phase: "commit", nodeId: "s", field: "padding", value: { top: "none", bottom: "m" } },
    ]);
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

  /**
   * Lays the section out 100 px in from each side of a 1000 × 1000 page, as happy-dom doesn't: the
   * page's size is the frame's view (`pageSize`), as every box, the root's too, is the section's.
   */
  function inMiddleOfPage(): () => void {
    const rects = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(
        () =>
          ({ left: 100, top: 100, right: 900, bottom: 900, width: 800, height: 800 }) as DOMRect,
      );
    const width = vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000);
    const height = vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(1000);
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

  describe("the page's size, for the room past an element's edges (#2242)", () => {
    /**
     * The canvas's page as it is drawn: its root as tall as the frame's view, 748 px, the sections
     * in Puck's root drop zone running on to 2000 px, scrolled 766 px down; its own scroll size grown
     * by the canvas's grips past its edges, 12 px to the right and 24 below (#2242).
     */
    const zone = (height: number) => ({
      scrollWidth: 1135,
      scrollHeight: height,
      getBoundingClientRect: () => new DOMRect(0, -766, 1135, 748),
    });
    const page = (sections: ReturnType<typeof zone> | null = zone(2000)) => ({
      documentElement: {
        clientWidth: 1135,
        clientHeight: 748,
        scrollWidth: 1147,
        scrollHeight: 2024,
        getBoundingClientRect: () => new DOMRect(0, -766, 1135, 748),
      },
      querySelector: (selector: string) =>
        selector.includes("root:default-zone") ? sections : null,
    });
    /**
     * A full-width section at the page's end, its padding enough to hold its grips inside: 64 px
     * top and bottom, 24 px at the sides.
     */
    const section = { left: 0, top: 1600, width: 1135, height: 400 };
    const padding = { top: 64, right: 24, bottom: 64, left: 24 };
    const placed = (size: { readonly width: number; readonly height: number }) =>
      placeGrips(
        padding,
        {
          top: section.top,
          right: size.width - (section.left + section.width),
          bottom: size.height - (section.top + section.height),
          left: section.left,
        },
        { top: section.top, bottom: size.height - (section.top + section.height) },
        1,
      );

    it("is how far the sections reach, never the page's scroll size, which the grips past its edges grow", () => {
      expect(pageSize(page())).toEqual({ width: 1135, height: 2000 });
    });

    it("puts a section's right grip, and its bottom grips, onto the page's edge however far a grip overflows it", () => {
      // Measured by its scroll size, the right grip would read its own 12 px overflow as room for
      // it past the edge, and stay there, the canvas scrolled sideways (#2242); the bottom's too.
      const scrolled = page().documentElement;
      expect(placed({ width: scrolled.scrollWidth, height: scrolled.scrollHeight }).edge).toBe(
        "left",
      );
      expect(placed(pageSize(page()))).toMatchObject({
        edge: "right bottom left",
        marginEdge: "bottom",
      });
    });

    it("gives a section above the page's end its room below, though the page's root is as tall as the view", () => {
      // The root's box, 748 px, would put every section below the first screen on the page's end.
      const above = { left: 0, top: 1000, width: 1135, height: 400 };
      const bottom = pageSize(page()).height - (above.top + above.height);
      expect(bottom).toBe(600);
      expect(
        placeGrips(padding, { top: 1000, right: 0, bottom, left: 0 }, { top: 1000, bottom }, 1),
      ).toMatchObject({ edge: "right left", marginEdge: "" });
    });

    it("is the frame's view for a page shorter than it, which the frame shows above empty canvas", () => {
      expect(pageSize(page(zone(500)))).toEqual({ width: 1135, height: 748 });
    });

    it("is the root's box with no drop zone, such as a page drawn outside Puck", () => {
      expect(pageSize(page(null))).toEqual({ width: 1135, height: 748 });
    });
  });

  it("leaves a section's bottom grips off the edge where the page's sections reach below it, though its root is as tall as the view (#2242)", () => {
    // A section 1000 to 1400 px down a page whose root, as in the canvas, is as tall as the view,
    // 748 px, its sections in Puck's root drop zone reaching 2000 px.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return this.tagName === "SECTION"
        ? new DOMRect(0, 1000, 1135, 400)
        : new DOMRect(0, 0, 1135, 748);
    });
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
      return this.matches('[data-puck-dropzone="root:default-zone"]') ? 2000 : 748;
    });
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(1135);
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1135);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(748);
    try {
      show({}, "padding: 64px 24px; margin: 0", "", true);
      const box = host.querySelector<HTMLElement>(".wf-padding-grips");
      // Its sides are the page's edges; below it, 600 px of the page.
      expect(box?.dataset["edge"]?.split(" ").sort()).toEqual(["left", "right"]);
    } finally {
      vi.restoreAllMocks();
    }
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

describe("sideBand (#1830)", () => {
  it("is the padding inside an edge and the margin outside it", () => {
    document.body.innerHTML = `<section style="padding: 64px 16px; margin: 24px 0"></section>`;
    const element = document.querySelector("section");
    if (element === null) throw new Error("no section");
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 100, y: 200, width: 400, height: 300 }),
    );
    const [padding, margin] = sectionFields;
    if (padding === undefined || margin === undefined) throw new Error("no box fields");

    expect(sideBand(element, padding, "top")).toEqual({
      left: 100,
      top: 200,
      right: 500,
      bottom: 264,
    });
    expect(sideBand(element, padding, "right")).toMatchObject({ left: 484, right: 500 });
    expect(sideBand(element, margin, "bottom")).toMatchObject({ top: 500, bottom: 524 });
    document.body.innerHTML = "";
  });
});

describe("placeAdd (#1826)", () => {
  // A section 400 px wide and 40 tall at the top of the view; its bottom edge at 40, its middle 200.
  const edge = { left: 0, right: 400, bottom: 40 };
  const everywhere = { left: Number.NEGATIVE_INFINITY, right: Number.POSITIVE_INFINITY };
  const line = (left: number, right: number, top = 26, bottom = 38) => ({
    left,
    top,
    right,
    bottom,
  });

  it("stays centred on the edge where the bottom padding holds its inner half, at the zoom", () => {
    expect(placeAdd(edge, 12, 0, [line(0, 400)], everywhere, 1)).toEqual(ADD_ON_EDGE);
    // 24 px of padding at 50% is 12 on screen: still enough.
    expect(placeAdd(edge, 24, 0, [line(0, 400)], everywhere, 0.5)).toEqual(ADD_ON_EDGE);
  });

  it("leaves the middle of a deep enough padding where a hint drawn larger reaches it (#1789)", () => {
    // 20 px of padding at 100%: enough, but a hint drawn from 20 to 36 px reaches the + (28 to 52).
    const hint = { left: 0, top: 20, right: 330, bottom: 36 };
    expect(placeAdd(edge, 20, 60, [hint], everywhere, 1)).toEqual({ outside: true, shift: 0 });
    // No room below either: along the edge, past the hint.
    expect(placeAdd(edge, 20, 0, [hint], everywhere, 1).shift).toBe(142);
  });

  it("goes below the edge on a short section where the page has room for it there", () => {
    expect(placeAdd(edge, 4, 27, [line(150, 250)], everywhere, 1)).toEqual({
      outside: true,
      shift: 0,
    });
    // 40 px of room at 50% is 20 on screen: not enough for 24 and its gap.
    expect(placeAdd(edge, 4, 40, [line(150, 250)], everywhere, 0.5).outside).toBe(false);
  });

  it("doesn't go below the edge onto a bar placed there, or the next section's text: it slides", () => {
    // Below the edge, past the band the + covers on it (28 to 52).
    const bar = { left: 150, top: 54, right: 300, bottom: 84 };
    const placed = placeAdd(edge, 4, 60, [bar], everywhere, 1);
    expect(placed.outside).toBe(false);
    expect(placed.shift).toBe(0);
    // A bar below and text along the edge's middle: past both.
    expect(placeAdd(edge, 4, 60, [bar, line(150, 250)], everywhere, 1).shift).toBe(62);
  });

  it("slides right along the edge, clear of the text, where there's no room below", () => {
    // Text from 150 to 250 near the edge: the + (12 either side) first clear centred at 262.
    const placed = placeAdd(edge, 4, 0, [line(150, 250)], everywhere, 1);
    expect(placed.outside).toBe(false);
    expect(placed.shift).toBe(62);
    // A line well above the edge doesn't count.
    expect(placeAdd(edge, 4, 0, [line(150, 250, 0, 10)], everywhere, 1).shift).toBe(0);
  });

  it("stays inside the section and the part the canvas shows, or centred where nothing is clear", () => {
    // Shown only up to 280: the + can't go past 268, and text reaches 270.
    expect(placeAdd(edge, 4, 0, [line(150, 270)], { left: 0, right: 280 }, 1)).toEqual(ADD_ON_EDGE);
    // Text along the whole edge: nowhere clear.
    expect(placeAdd(edge, 4, 0, [line(0, 400)], everywhere, 1)).toEqual(ADD_ON_EDGE);
    // Starts at the left of the part shown when the section's middle is scrolled out of it.
    const scrolled = placeAdd(edge, 4, 0, [], { left: 300, right: 400 }, 1);
    expect(scrolled.shift).toBe(112);
  });

  it("keeps clear of a bar along the edge as of text", () => {
    const bar = { left: 180, top: 30, right: 330, bottom: 60 };
    expect(placeAdd(edge, 4, 0, [bar], everywhere, 1).shift).toBe(142);
  });
});

describe("firstClearAlong (#1826, #1957)", () => {
  it("finds the first clear place either way along an edge, past what's in the way, or none", () => {
    const spans = [{ low: 100, high: 300 }];
    // Right from 200: past the span's end, a target 12 either side centred at 312.
    expect(firstClearAlong(200, 1000, 12, spans)).toBe(312);
    // Left: centred at 88.
    expect(firstClearAlong(200, 0, 12, spans)).toBe(88);
    // Not past `to`, nor where nothing is clear.
    expect(firstClearAlong(200, 300, 12, spans)).toBeUndefined();
    expect(firstClearAlong(200, 1000, 12, [{ low: 0, high: 2000 }])).toBeUndefined();
    // Clear where it starts.
    expect(firstClearAlong(50, 1000, 12, spans)).toBe(50);
  });

  it("ends past a span whose end comes back a hair short in floating point (CI's hang at 150%)", () => {
    // (high + half) - half is a hair below high for these: the span stopped it for ever.
    const high = 253.25505952262418;
    const half = 21.431379445653977;
    expect(high + half - half).toBeLessThan(high);
    expect(firstClearAlong(200, 1000, half, [{ low: 100, high }])).toBe(high + half);
  });

  it("always ends, either way, with a place clear of every span or none (fractional boxes)", () => {
    const span = fc
      .tuple(
        fc.double({ min: -500, max: 1500, noNaN: true }),
        fc.double({ min: 0, max: 600, noNaN: true }),
      )
      .map(([low, length]) => ({ low, high: low + length }));
    fc.assert(
      fc.property(
        fc.double({ min: -500, max: 1500, noNaN: true }),
        fc.double({ min: -500, max: 1500, noNaN: true }),
        fc.double({ min: 0, max: 40, noNaN: true }),
        fc.array(span, { maxLength: 12 }),
        (from, to, half, spans) => {
          const x = firstClearAlong(from, to, half, spans);
          if (x === undefined) return;
          // Within the stretch searched, and past every span it met: none overlaps it by more than
          // a rounding error.
          expect(Math.min(from, to) - 1e-6 <= x && x <= Math.max(from, to) + 1e-6).toBe(true);
          for (const each of spans) {
            const overlap = Math.min(each.high, x + half) - Math.max(each.low, x - half);
            expect(overlap).toBeLessThan(1e-6);
          }
        },
      ),
      { numRuns: 2000 },
    );
  });
});

describe("gripShift (#1957)", () => {
  // A top grip's target, 28 wide and 24 deep, left of the middle of an edge from 0 to 600.
  const target = { left: 254, top: 88, right: 282, bottom: 112 };
  const edge = { low: 0, high: 600 };
  const shown = { low: 0, high: 960 };
  const bar = (left: number, right: number, top = 64, bottom = 113) => ({
    left,
    top,
    right,
    bottom,
  });

  it("stays where nothing covers its target, or the bar is off its band", () => {
    expect(gripShift(target, "top", [], edge, shown)).toBe(0);
    expect(gripShift(target, "top", [bar(0, 200)], edge, shown)).toBe(0);
    // A bar above the band it covers.
    expect(gripShift(target, "top", [bar(0, 600, 0, 80)], edge, shown)).toBe(0);
  });

  it("moves left along its edge first, clear of the bar, away from the +", () => {
    // The bar from 150 to 460: the grip (14 either side) centred at 136, 132 left of 268.
    expect(gripShift(target, "top", [bar(150, 460)], edge, shown)).toBe(-132);
  });

  it("moves right where the bar reaches the edge's left end, and keeps clear of the +", () => {
    expect(gripShift(target, "top", [bar(0, 461)], edge, shown)).toBe(207);
    // The + at 475 to 499 on the band too: past it.
    const add = { left: 475, top: 100, right: 499, bottom: 124 };
    expect(gripShift(target, "top", [bar(0, 461), add], edge, shown)).toBe(245);
  });

  it("goes just past the bar's end, off its edge, where the bar spans the whole edge", () => {
    // A narrow element from 200 to 400 under a bar from 180 to 641: past the bar, in the part shown.
    const narrow = { left: 286, top: 88, right: 314, bottom: 112 };
    expect(gripShift(narrow, "top", [bar(180, 641)], { low: 200, high: 400 }, shown)).toBe(-134);
    // Nothing clear in the part shown either: it stays.
    expect(gripShift(narrow, "top", [bar(0, 960)], { low: 200, high: 400 }, shown)).toBe(0);
  });

  it("moves a side's grip up first, then down, for a bar docked over its middle", () => {
    // A right grip, 24 wide and 28 tall, centred 300 down an edge from 0 to 800.
    const right = { left: 590, top: 286, right: 614, bottom: 314 };
    const docked = { left: 300, top: 280, right: 760, bottom: 330 };
    expect(gripShift(right, "right", [docked], { low: 0, high: 800 }, { low: 0, high: 800 })).toBe(
      -34,
    );
  });
});

describe("useGripShifts (#1957)", () => {
  /** Boxes as the canvas lays them out: happy-dom lays nothing out. */
  const at = (
    element: Element,
    box: { left: number; top: number; right: number; bottom: number },
  ) =>
    vi.spyOn(element, "getBoundingClientRect").mockImplementation(
      () =>
        ({
          ...box,
          x: box.left,
          y: box.top,
          width: box.right - box.left,
          height: box.bottom - box.top,
          toJSON: () => box,
        }) as DOMRect,
    );
  const frame = () => new Promise((done) => requestAnimationFrame(() => done(undefined)));

  /**
   * A Section 600 wide at 100 to 400 down, selected: its grips in an outline in Puck's overlay, with
   * its bar from `barLeft` to `barRight`, 64 to 113 down, over its top margin grip's band.
   */
  function selected(barLeft: number, barRight: number) {
    document.body.innerHTML =
      '<div data-puck-component="s"><section style="padding: 64px 16px"><p>Hello</p></section></div>' +
      // As chrome.tsx draws it: the bar in a wrapper, which `followPlacement` moves.
      '<div data-puck-overlay><div class="moved"><div class="_ActionBar_x"></div></div><div class="outline"></div></div>';
    const section = document.querySelector("section");
    const bar = document.querySelector<HTMLElement>("._ActionBar_x");
    const outline = document.querySelector<HTMLDivElement>(".outline");
    if (section === null || bar === null || outline === null) throw new Error("no canvas");
    at(section, { left: 0, top: 100, right: 600, bottom: 400 });
    const barAt = at(bar, { left: barLeft, top: 64, right: barRight, bottom: 113 });
    host = outline;
    root = createRoot(outline);
    // Each grip measured where its CSS puts it: the top margin grip 80 px left of the middle.
    const measured = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
    measured.mockImplementation(function (this: HTMLElement) {
      const side = this.dataset.side;
      const margin = this.dataset.property === "margin";
      const shift = Number.parseFloat(this.style.getPropertyValue("--wf-grip-shift")) || 0;
      // A side's grip halfway down its edge; a top or bottom one left of the middle, where its CSS
      // moves it, as the canvas lays it out.
      const across = side === "left" || side === "right";
      const y = across ? 236 + shift : side === "top" ? (margin ? 76 : 88) : margin ? 400 : 376;
      const left = across ? (side === "left" ? 4 : 572) : (margin ? 220 : 254) + shift;
      return {
        left,
        top: y,
        right: left + 28,
        bottom: y + 24,
        x: left,
        y,
        width: 28,
        height: 24,
        toJSON: () => ({}),
      } as DOMRect;
    });
    act(() =>
      root.render(
        <SpacingHandles
          nodeId="s"
          fields={sectionFields}
          props={{ padding: {} }}
          breakpoint={() => breakpoint}
          onFieldDrag={(drag) => drags.push(drag)}
          onGripPicker={(picker) => pickers.push(picker)}
        />,
      ),
    );
    return { section, bar, barAt, measured };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("moves a grip the bar covers along its edge, and leaves the others", () => {
    selected(150, 460);

    // Both top grips under the bar: the padding grip (254 to 282) left of it, centred at 136; the
    // margin grip (220 to 248) left of that, clear of it too, centred at 108.
    expect(grip("padding", "top").style.getPropertyValue("--wf-grip-shift")).toBe("-132px");
    expect(grip("margin", "top").style.getPropertyValue("--wf-grip-shift")).toBe("-126px");
    // The bottom ones, off the bar's band, stay.
    expect(grip("padding", "bottom").style.getPropertyValue("--wf-grip-shift")).toBe("");
  });

  it("places them again as the bar moves, never as the element's text is typed", async () => {
    const { bar, barAt, measured } = selected(150, 460);
    await frame();
    const placings = () =>
      measured.mock.instances.filter((element) => (element as HTMLElement).dataset.side === "top")
        .length;
    const first = placings();

    // Typed in the element: nothing is placed again.
    act(() => {
      document.querySelector("p")?.append(" there");
    });
    await frame();
    expect(placings()).toBe(first);

    // The bar moved right, off the grip: placed again, once, the grip back where it was.
    barAt.mockImplementation(
      () =>
        ({
          left: 300,
          top: 64,
          right: 610,
          bottom: 113,
          x: 300,
          y: 64,
          width: 310,
          height: 49,
          toJSON: () => ({}),
        }) as DOMRect,
    );
    // Moved by its wrapper, as `followPlacement` moves it.
    const wrapper = bar.parentElement;
    if (wrapper === null) throw new Error("no wrapper");
    wrapper.style.transform = "translateX(150px)";
    await frame();
    await frame();
    expect(placings()).toBeGreaterThan(first);
    expect(grip("margin", "top").style.getPropertyValue("--wf-grip-shift")).toBe("");
  });

  it("moves them at most 20 times a second, then holds them till the bar rests (CI's hang)", async () => {
    const { bar, barAt, measured } = selected(150, 460);
    const wrapper = bar.parentElement;
    if (wrapper === null) throw new Error("no wrapper");
    await frame();
    // Each placing measures the top margin grip once.
    const top = grip("margin", "top");
    const placings = () => measured.mock.instances.filter((element) => element === top).length;
    const first = placings();
    performance.clearMarks(GRIPS_HELD);
    // A bar that moves every frame, as a loop would move it: the grips follow it only so far.
    for (let step = 1; step <= 80; step += 1) {
      // A new place each time: the hook's frame may come after the next step's.
      const left = 150 + step;
      barAt.mockImplementation(
        () =>
          ({
            left,
            top: 64,
            right: left + 310,
            bottom: 113,
            x: left,
            y: 64,
            width: 310,
            height: 49,
            toJSON: () => ({}),
          }) as DOMRect,
      );
      // As the attribute, which happy-dom reports as Chromium reports a style set.
      wrapper.setAttribute("style", `transform: translateX(${step}px)`);
      await frame();
    }
    expect(placings() - first).toBeLessThanOrEqual(20);
    expect(performance.getEntriesByName(GRIPS_HELD).length).toBeGreaterThan(0);
    // Once it rests, a second later, they're placed again.
    const before = placings();
    barAt.mockImplementation(
      () =>
        ({
          left: 0,
          top: 64,
          right: 310,
          bottom: 113,
          x: 0,
          y: 64,
          width: 310,
          height: 49,
          toJSON: () => ({}),
        }) as DOMRect,
    );
    await new Promise((done) => setTimeout(done, 1100));
    await frame();
    expect(placings()).toBeGreaterThan(before);
  });
});

describe("gripShift keeps a side's grip on its element (CI's hang, #1957)", () => {
  it("moves a side's grip only along its element's edge, never past it, where it'd make the page taller", () => {
    const right = { left: 590, top: 286, right: 614, bottom: 314 };
    // A bar over the whole of a short element's side: nothing clear on the edge, and the edge is all
    // it may use, so it stays.
    const docked = { left: 300, top: 260, right: 760, bottom: 340 };
    const edge = { low: 270, high: 330 };
    expect(gripShift(right, "right", [docked], edge, edge)).toBe(0);
  });
});

describe("a spacing grip's picker (#1830)", () => {
  const key = (element: HTMLElement, name: string, keys: KeyboardEventInit = {}) => {
    const pressed = new KeyboardEvent("keydown", {
      key: name,
      bubbles: true,
      cancelable: true,
      ...keys,
    });
    act(() => {
      element.dispatchEvent(pressed);
    });
    return pressed;
  };

  it("asks for the picker on a press let go within the click's slop, at its edge too, with no step", () => {
    show({ top: "m", bottom: "m" });
    const top = grip("padding", "top");

    press(top, 100, {}, 50);
    move(top, 104, {}, 50);
    release(top, 104);

    expect(drags).toEqual([]);
    expect(pickers).toEqual([
      expect.objectContaining({
        nodeId: "s",
        field: "padding",
        side: "top",
        label: "Space inside",
        sides: ["top", "right", "bottom", "left"],
        scope: "side",
        value: { top: "m", bottom: "m" },
      }),
    ]);
    // As the picker closes, the focus goes back to the grip.
    pickers[0]?.focusGrip();
    expect(document.activeElement).toBe(top);
  });

  it("drags once the press leaves the slop, and asks for no picker", () => {
    show({ top: "m", bottom: "m" });
    const top = grip("padding", "top");

    press(top, 100, {}, 50);
    move(top, 105, {}, 50);
    release(top, 105);

    expect(pickers).toEqual([]);
    expect(drags.map((drag) => drag.phase)).toEqual(["start", "commit"]);
  });

  it("chooses the sides as a drag does: Shift the side across, Ctrl+Shift every side", () => {
    show({});

    press(grip("padding", "left"), 0, { shiftKey: true });
    release(grip("padding", "left"), 0);
    press(grip("padding", "left"), 0, { shiftKey: true, ctrlKey: true });
    release(grip("padding", "left"), 0);

    expect(pickers.map((picker) => picker.scope)).toEqual(["pair", "every"]);
  });

  it("asks for it on Enter or Space, and keeps those keys from the canvas's shortcuts", () => {
    show({ top: "m" }, "padding: 64px 16px; margin: 0", "");
    const bottom = grip("padding", "bottom");
    const heard = vi.fn();
    document.addEventListener("keydown", heard);

    const enter = key(bottom, "Enter");
    const space = key(bottom, " ", { shiftKey: true });
    document.removeEventListener("keydown", heard);

    expect(pickers.map((picker) => [picker.side, picker.scope])).toEqual([
      ["bottom", "side"],
      ["bottom", "pair"],
    ]);
    expect([enter.defaultPrevented, space.defaultPrevented]).toEqual([true, true]);
    expect(heard).not.toHaveBeenCalled();
  });

  it("is one Tab stop, which the arrows move from grip to grip, kept from the canvas", () => {
    show({ top: "m" });
    const stops = () =>
      [...host.querySelectorAll<HTMLElement>(".wf-grip")].map((each) => each.tabIndex);
    expect(stops()).toEqual([0, -1, -1, -1, -1, -1]);
    const heard = vi.fn();
    document.addEventListener("keydown", heard);

    const right = key(grip("padding", "top"), "ArrowRight");
    expect(document.activeElement).toBe(grip("padding", "right"));
    key(grip("padding", "right"), "ArrowUp");
    key(grip("padding", "top"), "ArrowLeft");
    document.removeEventListener("keydown", heard);

    // Round from the first to the last, the margin's bottom.
    expect(document.activeElement).toBe(grip("margin", "bottom"));
    expect(stops()).toEqual([-1, -1, -1, -1, -1, 0]);
    expect(right.defaultPrevented).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    // Tab and other keys are the page's: a grip doesn't keep them.
    expect(key(grip("margin", "bottom"), "Tab").defaultPrevented).toBe(false);
    expect(key(grip("margin", "bottom"), "Tab", { shiftKey: true }).defaultPrevented).toBe(false);
  });

  it("leaves an arrow with Ctrl, Cmd or Alt held to the app's shortcuts", () => {
    show({ top: "m" });
    const top = grip("padding", "top");
    top.focus();
    const heard = vi.fn();
    document.addEventListener("keydown", heard);

    const pressed = [
      key(top, "ArrowDown", { ctrlKey: true }),
      key(top, "ArrowDown", { metaKey: true }),
      key(top, "ArrowDown", { altKey: true }),
    ];
    document.removeEventListener("keydown", heard);

    expect(pressed.map((each) => each.defaultPrevented)).toEqual([false, false, false]);
    expect(heard).toHaveBeenCalledTimes(3);
    expect(document.activeElement).toBe(top);
  });

  it("starts at the first grip when the one it kept has gone", () => {
    show({ top: "m" });
    key(grip("padding", "top"), "ArrowLeft");
    // The same element, now with its padding's grips only.
    act(() =>
      root.render(
        <SpacingHandles
          nodeId="s"
          fields={sectionFields.filter((field) => field.property === "padding")}
          props={{ padding: {} }}
          breakpoint={() => breakpoint}
          onFieldDrag={(drag) => drags.push(drag)}
          onGripPicker={(picker) => pickers.push(picker)}
        />,
      ),
    );

    expect(
      [...host.querySelectorAll<HTMLElement>(".wf-grip")].map((each) => each.tabIndex),
    ).toEqual([0, -1, -1, -1]);
  });

  it("starts another element's grips at the first again", () => {
    show({ top: "m" });
    key(grip("padding", "top"), "ArrowLeft");
    act(() =>
      root.render(
        <SpacingHandles
          nodeId="t"
          fields={sectionFields}
          props={{ padding: {} }}
          breakpoint={() => breakpoint}
          onFieldDrag={(drag) => drags.push(drag)}
          onGripPicker={(picker) => pickers.push(picker)}
        />,
      ),
    );

    expect(
      [...host.querySelectorAll<HTMLElement>(".wf-grip")].map((each) => each.tabIndex),
    ).toEqual([0, -1, -1, -1, -1, -1]);
  });

  it("names each grip by its side and size, and takes the canvas's focus style", () => {
    show({ top: "m" });

    expect(grip("padding", "top").getAttribute("aria-label")).toBe("Space inside Top: M");
    expect(grip("padding", "left").getAttribute("aria-label")).toBe("Space inside Left: Default");
    expect(grip("padding", "top").classList.contains("wf-focus")).toBe(true);
    expect(grip("padding", "top").hasAttribute("aria-hidden")).toBe(false);
  });

  it("names a side in px Custom in Simple mode, its px in Advanced, as the level changes (C4a)", async () => {
    const advanced = OPTION_ATTRIBUTES.advanced;
    const root = document.documentElement;
    show({ top: 13 });
    act(() => grip("padding", "top").focus());

    expect(grip("padding", "top").getAttribute("aria-label")).toBe("Space inside Top: Custom");
    // The app turns Advanced mode on with the grip focused: its name follows, its focus stays.
    await act(async () => root.toggleAttribute(advanced, true));
    expect(grip("padding", "top").getAttribute("aria-label")).toBe("Space inside Top: 13 px");
    expect(document.activeElement).toBe(grip("padding", "top"));
    await act(async () => root.removeAttribute(advanced));
    expect(grip("padding", "top").getAttribute("aria-label")).toBe("Space inside Top: Custom");
  });
});

describe("useAddPlace (#1826)", () => {
  /** A Section with a hint, and an outline holding its + placed by the hook. */
  function AddOf({ shown }: { readonly shown: boolean }) {
    const add = useRef<HTMLButtonElement>(null);
    useAddPlace(add, "s", shown);
    return (
      <div className="wf-outline">
        {shown ? <button ref={add} type="button" className="wf-add" /> : null}
      </div>
    );
  }

  let addRoot: Root;
  afterEach(() => {
    act(() => addRoot.unmount());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it("places the + again for a hint that appears later, once its style changes (PR 1901's review)", async () => {
    document.body.innerHTML = '<div data-puck-component="s"><section></section></div>';
    const outer = document.createElement("div");
    document.body.append(outer);
    addRoot = createRoot(outer);
    act(() => addRoot.render(<AddOf shown />));
    await new Promise((done) => setTimeout(done, 0));
    // A Contact button turned off after the section was selected: its hint shows.
    const hint = document.createElement("span");
    hint.setAttribute("data-wf-hint", "Turn on a button");
    document.querySelector("section")?.append(hint);
    const measured = vi.spyOn(hint, "getBoundingClientRect");
    await new Promise((done) => setTimeout(done, 0));
    const before = measured.mock.calls.length;

    hint.style.setProperty("--wf-hint-room", "300px");
    await new Promise((done) => setTimeout(done, 0));
    expect(measured.mock.calls.length).toBe(before + 1);
    // Another element's style in the section is passed over.
    document.querySelector<HTMLElement>("section")?.style.setProperty("color", "red");
    await new Promise((done) => setTimeout(done, 0));
    expect(measured.mock.calls.length).toBe(before + 1);
  });

  it("places the + again for a hint that appears with no style written, never for text", async () => {
    document.body.innerHTML = '<div data-puck-component="s"><section><p>Hello</p></section></div>';
    const outer = document.createElement("div");
    document.body.append(outer);
    addRoot = createRoot(outer);
    act(() => addRoot.render(<AddOf shown />));
    await new Promise((done) => setTimeout(done, 0));
    // A hint that needs no room or shift: nothing writes its style.
    const hint = document.createElement("span");
    hint.setAttribute("data-wf-hint", "Turn on a button");
    const measured = vi.spyOn(hint, "getBoundingClientRect");

    document.querySelector("section")?.append(hint);
    await new Promise((done) => setTimeout(done, 0));
    const placed = measured.mock.calls.length;
    expect(placed).toBeGreaterThan(0);
    // Text typed, a paragraph added: passed over.
    document.querySelector("p")?.append(" there");
    document.querySelector("section")?.append(document.createElement("p"));
    await new Promise((done) => setTimeout(done, 0));
    expect(measured.mock.calls.length).toBe(placed);
  });

  it("places the + again once a hint's style changes, and never writes a hint's style", async () => {
    document.body.innerHTML =
      '<div data-puck-component="s"><section><span data-wf-hint="Turn on a button"></span></section></div>';
    const hint = document.querySelector<HTMLElement>("[data-wf-hint]");
    if (hint === null) throw new Error("no hint");
    // Each placing measures the hint once, where it's drawn.
    const measured = vi.spyOn(hint, "getBoundingClientRect");
    const mutations: MutationRecord[] = [];
    const watched = new MutationObserver((records) => mutations.push(...records));
    watched.observe(hint, { attributes: true });
    const outer = document.createElement("div");
    document.body.append(outer);
    addRoot = createRoot(outer);
    act(() => addRoot.render(<AddOf shown />));
    await new Promise((done) => setTimeout(done, 0));
    const first = measured.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    // Placing it wrote nothing to the hint: the two can't set each other off.
    expect(mutations).toEqual([]);

    // `keepHintsOnPage` gives the hint its room: placed again, once.
    hint.style.setProperty("--wf-hint-room", "300px");
    await new Promise((done) => setTimeout(done, 0));
    expect(measured.mock.calls.length).toBe(first + 1);
    expect(mutations.map((record) => record.attributeName)).toEqual(["style"]);
    watched.disconnect();
  });

  /**
   * A section ending 900 px down the page, with no bottom padding, so its + goes below it where the
   * page has room: in Puck's root drop zone, which reaches `reach` down, on a page whose own scroll
   * size the canvas's chrome has grown to 1200.
   */
  function onPageReaching(reach: number): void {
    document.body.innerHTML =
      '<div data-puck-dropzone="root:default-zone"><div data-puck-component="s"><section style="padding-bottom: 0"></section></div></div>';
    const zone = document.querySelector<HTMLElement>('[data-puck-dropzone="root:default-zone"]');
    const section = document.querySelector("section");
    if (zone === null || section === null) throw new Error("no page");
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this === section) return new DOMRect(0, 100, 1000, 800);
      if (this === zone || this === document.documentElement) return new DOMRect(0, 0, 1000, 600);
      return new DOMRect(0, 0, 0, 0);
    });
    vi.spyOn(zone, "scrollHeight", "get").mockReturnValue(reach);
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(1200);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(600);
  }

  it("goes below a section only where the page's content reaches below it, never by the page's scroll size (#2242)", async () => {
    // The sections end at this one: no room below, though the chrome has grown the scroll size.
    onPageReaching(900);
    const outer = document.createElement("div");
    document.body.append(outer);
    addRoot = createRoot(outer);
    act(() => addRoot.render(<AddOf shown />));
    await new Promise((done) => setTimeout(done, 0));
    expect(document.querySelector(".wf-add")?.hasAttribute("data-outside")).toBe(false);
  });

  it("goes below a section where the page's content has room for it there", async () => {
    onPageReaching(1200);
    const outer = document.createElement("div");
    document.body.append(outer);
    addRoot = createRoot(outer);
    act(() => addRoot.render(<AddOf shown />));
    await new Promise((done) => setTimeout(done, 0));
    expect(document.querySelector(".wf-add")?.hasAttribute("data-outside")).toBe(true);
  });
});
