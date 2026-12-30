// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { revealInScrollers } from "./canvas-scroll.js";
import { scrollersAround, shownBox } from "./shown-box.js";

/** A box at `rect` that scrolls what's in it as `overflow` says, `bar` px of it its scroll bar. */
function scroller(rect: DOMRect, overflow = "overflow-x: auto", bar = 0) {
  const element = document.createElement("div");
  element.setAttribute("style", overflow);
  element.getBoundingClientRect = () => rect;
  Object.defineProperty(element, "clientWidth", { value: rect.width });
  Object.defineProperty(element, "clientHeight", { value: rect.height - bar });
  return element;
}

/** An element drawn at `rect`. */
function drawn(rect: DOMRect) {
  const element = document.createElement("figure");
  element.getBoundingClientRect = () => rect;
  return element;
}

afterEach(() => document.body.replaceChildren());

describe("shownBox (#1667)", () => {
  /** What shows of an element at `rect`, in a row 400 px wide from 100, as left and width. */
  const inRow = (rect: DOMRect) => {
    const row = scroller(new DOMRect(100, 0, 400, 200));
    const element = drawn(rect);
    row.append(element);
    document.body.append(row);
    const shown = shownBox(element);
    return shown === null ? null : [shown.left, shown.width];
  };

  it("is the whole element where no box scrolls around it", () => {
    const element = drawn(new DOMRect(-50, 20, 3000, 100));
    document.body.append(element);
    expect(shownBox(element)).toEqual(new DOMRect(-50, 20, 3000, 100));
  });

  it("is cut at the row's edges, and nothing outside them", () => {
    expect(inRow(new DOMRect(150, 0, 100, 150))).toEqual([150, 100]);
    expect(inRow(new DOMRect(40, 0, 100, 150))).toEqual([100, 40]);
    expect(inRow(new DOMRect(450, 0, 100, 150))).toEqual([450, 50]);
    expect(inRow(new DOMRect(0, 0, 100, 150))).toBeNull();
    expect(inRow(new DOMRect(900, 0, 100, 150))).toBeNull();
  });

  it("is cut by each of the boxes, one inside another, above their scroll bars", () => {
    const outer = scroller(new DOMRect(0, 0, 300, 120), "overflow-y: scroll", 15);
    const inner = scroller(new DOMRect(50, 10, 400, 200));
    const element = drawn(new DOMRect(20, 10, 500, 190));
    inner.append(element);
    outer.append(inner);
    document.body.append(outer);
    expect(scrollersAround(element)).toEqual([inner, outer]);
    expect(shownBox(element)).toEqual(new DOMRect(50, 10, 250, 95));
  });

  it("leaves out the page's own scroll, and a box that only cuts what's in it", () => {
    document.body.style.overflow = "auto";
    const cut = scroller(new DOMRect(0, 0, 100, 100), "overflow: hidden");
    const element = drawn(new DOMRect(0, 0, 500, 50));
    cut.append(element);
    document.body.append(cut);
    expect(scrollersAround(element)).toEqual([]);
    expect(shownBox(element)?.width).toBe(500);
    document.body.removeAttribute("style");
  });
});

describe("revealInScrollers (#1667)", () => {
  /** How a row 400 px wide from 100 scrolls to show an element `width` px wide at `left`. */
  const scrolledFor = (left: number, width: number, hidden = false) => {
    const row = scroller(new DOMRect(100, 0, 400, 200));
    const scrollBy = vi.fn();
    row.scrollBy = scrollBy;
    const element = drawn(new DOMRect(left, 0, width, 150));
    row.append(element);
    document.body.append(row);
    revealInScrollers(element, hidden);
    return scrollBy.mock.calls.map(([to]) => to);
  };

  it("leaves an element whole in view where it is", () => {
    expect(scrolledFor(100, 100)).toEqual([]);
    expect(scrolledFor(400, 100)).toEqual([]);
  });

  it("scrolls just far enough to show one cut or out of view, at once", () => {
    expect(scrolledFor(450, 100)).toEqual([{ left: 50, top: 0, behavior: "instant" }]);
    expect(scrolledFor(900, 100)).toEqual([{ left: 500, top: 0, behavior: "instant" }]);
    expect(scrolledFor(60, 100)).toEqual([{ left: -40, top: 0, behavior: "instant" }]);
  });

  it("leaves one that fills the row past both its edges", () => {
    expect(scrolledFor(50, 600)).toEqual([]);
  });

  it("after a zoom, moves only one wholly out of view", () => {
    expect(scrolledFor(450, 100, true)).toEqual([]);
    expect(scrolledFor(900, 100, true)).toEqual([{ left: 500, top: 0, behavior: "instant" }]);
  });
});
