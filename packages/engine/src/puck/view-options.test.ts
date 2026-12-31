// @vitest-environment happy-dom

import { PADDED_COLUMN_CLASS } from "@webforge/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewOptions } from "../canvas-engine.js";
import { applyViewOptions } from "./view-options.js";

const NONE: ViewOptions = {
  outlines: false,
  spacingOnHover: false,
  elementNames: false,
  extraBottomSpace: false,
  advanced: false,
};

/** Puck's wrapper around an element, at `top` on the page, holding the element's own markup. */
function element(id: string, top: number): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.setAttribute("data-puck-component", id);
  const inner = document.createElement("h2");
  inner.style.margin = "8px 0px 12px 0px";
  inner.style.padding = "4px 6px";
  wrapper.append(inner);
  const box = new DOMRect(10, top, 300, 40);
  wrapper.getBoundingClientRect = () => box;
  inner.getBoundingClientRect = () => box;
  document.body.append(wrapper);
  return inner;
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
});

/** Options shown by a test, taken away after it so no observer outlives it. */
const shown: (() => void)[] = [];
const apply = (...args: Parameters<typeof applyViewOptions>) => {
  const stop = applyViewOptions(...args);
  shown.push(stop);
  return stop;
};

afterEach(() => {
  for (const stop of shown.splice(0)) stop();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("applyViewOptions (F-ED-25)", () => {
  describe("over a Gallery's Row, a box that scrolls sideways (#1667)", () => {
    /** The page, 600 px wide, with a row from 100 to 500 and an element 200 px wide at each of `lefts`. */
    function row(...lefts: readonly number[]) {
      Object.defineProperty(document.documentElement, "clientWidth", {
        value: 600,
        configurable: true,
      });
      const strip = document.createElement("div");
      strip.style.overflowX = "auto";
      strip.getBoundingClientRect = () => new DOMRect(100, 50, 400, 200);
      Object.defineProperty(strip, "clientWidth", { value: 400 });
      Object.defineProperty(strip, "clientHeight", { value: 200 });
      const inners = lefts.map((_, index) => element(`p${index + 1}`, 60));
      const put = (by: number) => {
        inners.forEach((inner, index) => {
          const box = new DOMRect((lefts[index] ?? 0) - by, 60, 200, 40);
          inner.getBoundingClientRect = () => box;
          if (inner.parentElement !== null) inner.parentElement.getBoundingClientRect = () => box;
        });
      };
      put(0);
      strip.append(...inners.map((inner) => inner.parentElement ?? inner));
      document.body.append(strip);
      const scrollBy = (by: number) => {
        put(by);
        strip.dispatchEvent(new Event("scroll"));
      };
      return { inners, scrollBy };
    }
    const names = () =>
      [...document.querySelectorAll<HTMLElement>(".wf-view-name")].map((label) => [
        label.textContent,
        label.style.left,
      ]);

    it("names only what shows, where it shows, as the row scrolls", () => {
      const { scrollBy } = row(100, 320, 540);
      apply(document, { ...NONE, elementNames: true }, (id) => id);
      expect(names()).toEqual([
        ["p1", "100px"],
        ["p2", "320px"],
      ]);
      scrollBy(220);
      expect(names()).toEqual([
        ["p2", "100px"],
        ["p3", "320px"],
      ]);
      // The page's own scroll takes them with it: nothing to draw again.
      const frames = vi.fn();
      vi.stubGlobal("requestAnimationFrame", frames);
      document.dispatchEvent(new Event("scroll"));
      expect(frames).not.toHaveBeenCalled();
    });

    it("keeps a name wider than what shows of its element inside the page's right edge", () => {
      row(480);
      const wide = (left: number) => new DOMRect(left, 0, 150, 16);
      const create = document.createElement.bind(document);
      const made = vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
        const label = create(tag);
        // Measured where it fits, so it never widens the page, even for a moment.
        if (tag === "span") {
          label.getBoundingClientRect = () => {
            expect(label.style.left).toBe("");
            return wide(0);
          };
        }
        return label;
      });
      apply(document, { ...NONE, elementNames: true }, (id) => id);
      made.mockRestore();
      expect(names()).toEqual([["p1", "450px"]]);
    });

    it("cuts the spacing bands at the row's edges, and draws none out of view", () => {
      const { inners, scrollBy } = row(400);
      const [inner] = inners;
      if (inner === undefined) throw new Error("no element");
      inner.style.margin = "0px 30px";
      apply(document, { ...NONE, spacingOnHover: true }, () => undefined);
      inner.dispatchEvent(new Event("pointermove", { bubbles: true }));
      const band = (name: string) => {
        const found = document.querySelector<HTMLElement>(`.wf-view-${name}`);
        if (found === null) return "none";
        const side = (at: string) => found.style.getPropertyValue(`border-${at}-width`);
        return `${found.style.left} ${found.style.width} ${side("left")} ${side("right")}`;
      };
      // From 400 to 600, of which the row shows 100 px: neither band's right side.
      expect(band("margin")).toBe("370px 130px 30px 0px");
      expect(band("padding")).toBe("400px 100px 6px 0px");
      // Scrolled until its left part is cut: 4 px of the 6 on the left are gone.
      scrollBy(304);
      expect(band("padding")).toBe("100px 196px 2px 6px");
      expect(band("margin")).toBe("100px 226px 0px 30px");
      // Out of view, though its margin would still reach the row.
      scrollBy(510);
      expect(band("margin")).toBe("none");
      expect(band("padding")).toBe("none");
      scrollBy(0);
      expect(band("margin")).toBe("370px 130px 30px 0px");
    });
  });

  it("marks the document for each option that is on, and takes it all away again", () => {
    const stop = applyViewOptions(
      document,
      { ...NONE, outlines: true, extraBottomSpace: true },
      () => undefined,
    );
    const root = document.documentElement;

    expect(root.hasAttribute("data-wf-view-outlines")).toBe(true);
    expect(root.hasAttribute("data-wf-view-extra-space")).toBe(true);
    expect(root.hasAttribute("data-wf-view-names")).toBe(false);
    expect(document.head.querySelectorAll("style[data-webforge-view-css]")).toHaveLength(1);
    expect(document.querySelector(".wf-view-layer")).not.toBeNull();

    stop();
    expect(root.hasAttribute("data-wf-view-outlines")).toBe(false);
    expect(document.querySelector(".wf-view-layer")).toBeNull();
    // Applied again, the styles aren't added twice.
    apply(document, NONE, () => undefined)();
    expect(document.head.querySelectorAll("style[data-webforge-view-css]")).toHaveLength(1);
  });

  it("names each element above it, inside it at the top of the page, but not the selected one", () => {
    element("hero", 0);
    element("text", 100);
    element("faq", 200);
    const selected = document.createElement("div");
    selected.className = "wf-outline";
    selected.dataset.state = "selected";
    selected.dataset.wfId = "faq";
    document.body.append(selected);
    const names: Record<string, string> = { hero: "Hero", text: "Opening times", faq: "FAQ" };

    apply(document, { ...NONE, elementNames: true }, (id) => names[id]);

    const labels = [...document.querySelectorAll<HTMLElement>(".wf-view-name")];
    expect(labels.map((label) => [label.textContent, label.style.top])).toEqual([
      ["Hero", "0px"],
      ["Opening times", "84px"],
    ]);
    expect(labels[0]?.style.left).toBe("10px");
  });

  it("follows the page as it changes, not its hover and drag state", async () => {
    element("hero", 0);
    const observe = vi.spyOn(MutationObserver.prototype, "observe");
    apply(document, { ...NONE, elementNames: true }, () => "Section");

    // Only the attributes that lay elements out; not Puck's and dnd-kit's data- and aria- state.
    expect(observe).toHaveBeenCalledWith(
      document.body,
      expect.objectContaining({ attributeFilter: ["style", "class", "hidden"] }),
    );
    element("text", 100);
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.querySelectorAll(".wf-view-name")).toHaveLength(2);
    observe.mockRestore();
  });

  it("draws the hovered element's margin and padding, and nothing once the pointer leaves", () => {
    const inner = element("hero", 100);
    const stop = apply(document, { ...NONE, spacingOnHover: true }, () => undefined);

    inner.dispatchEvent(new Event("pointermove", { bubbles: true }));
    const margin = document.querySelector<HTMLElement>(".wf-view-margin");
    const padding = document.querySelector<HTMLElement>(".wf-view-padding");
    expect(margin?.style.top).toBe("92px");
    expect(margin?.style.height).toBe("60px");
    const sides = (box: HTMLElement | null) =>
      ["Top", "Right", "Bottom", "Left"].map((side) =>
        box?.style.getPropertyValue(`border-${side.toLowerCase()}-width`),
      );
    expect(sides(margin)).toEqual(["8px", "0px", "12px", "0px"]);
    expect(sides(padding)).toEqual(["4px", "6px", "4px", "6px"]);

    // A resize moves the bands with the element.
    inner.getBoundingClientRect = () => new DOMRect(10, 200, 300, 40);
    window.dispatchEvent(new Event("resize"));
    expect(margin?.style.top).toBe("192px");

    document.documentElement.dispatchEvent(new Event("pointerleave"));
    expect(document.querySelector(".wf-view-margin")).toBeNull();
    stop();
  });

  it("draws a Medium Section's padding on its column, which holds it (#643)", () => {
    const band = element("section", 100);
    band.style.padding = "0px";
    const column = document.createElement("div");
    column.className = PADDED_COLUMN_CLASS;
    column.style.padding = "64px 16px";
    column.getBoundingClientRect = () => new DOMRect(200, 100, 896, 40);
    band.append(column);
    apply(document, { ...NONE, spacingOnHover: true }, () => undefined);

    column.dispatchEvent(new Event("pointermove", { bubbles: true }));

    const padding = document.querySelector<HTMLElement>(".wf-view-padding");
    expect(padding?.style.left).toBe("200px");
    expect(padding?.style.width).toBe("896px");
    expect(padding?.style.getPropertyValue("border-top-width")).toBe("64px");
    // The margin is still the band's.
    expect(document.querySelector<HTMLElement>(".wf-view-margin")?.style.left).toBe("10px");
  });

  it("doesn't redraw names for Puck's overlays, and looks for the selected element once a draw", async () => {
    element("hero", 0);
    element("text", 100);
    element("faq", 200);
    const overlay = document.createElement("div");
    overlay.setAttribute("data-puck-overlay", "");
    document.body.append(overlay);
    const frames = vi.fn((callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("requestAnimationFrame", frames);
    const query = vi.spyOn(document, "querySelector");
    apply(document, { ...NONE, elementNames: true }, () => "Section");
    const selectedLookups = () =>
      query.mock.calls.filter(([selector]) => String(selector).includes('data-state="selected"'))
        .length;
    expect(frames).toHaveBeenCalledOnce();
    expect(selectedLookups()).toBe(1);

    // The hover outline moving: Puck's overlay, not the page.
    overlay.append(document.createElement("div"));
    await new Promise((resolve) => setTimeout(resolve));
    expect(frames).toHaveBeenCalledOnce();

    element("cta", 300);
    await new Promise((resolve) => setTimeout(resolve));
    expect(frames).toHaveBeenCalledTimes(2);
    expect(selectedLookups()).toBe(2);
    query.mockRestore();
  });

  it("moves the spacing bands with the page under a still pointer, and drops them with their element", async () => {
    const inner = element("hero", 100);
    apply(document, { ...NONE, spacingOnHover: true }, () => undefined);
    inner.dispatchEvent(new Event("pointermove", { bubbles: true }));
    expect(document.querySelector<HTMLElement>(".wf-view-margin")?.style.top).toBe("92px");

    // An element added above it (a drop, an undo) moves it down.
    inner.getBoundingClientRect = () => new DOMRect(10, 160, 300, 40);
    element("added", 0);
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.querySelector<HTMLElement>(".wf-view-margin")?.style.top).toBe("152px");

    // Deleted: no bands left behind.
    inner.parentElement?.remove();
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.querySelector(".wf-view-margin")).toBeNull();
  });
});
