// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  followPlacement,
  keepChipInPage,
  onFrameScrolled,
  placeBar,
  textLines,
} from "./bar-placement.js";
import { OUT_OF_VIEW_ATTRIBUTE } from "./puck-dom.js";
import type { Box } from "./shown-box.js";

const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});

/** The bar's place for an element at `element` in an 800 × 600 view, with a 200 × 30 bar. */
const place = (
  element: Box,
  { own = [], parent = [] }: { own?: readonly Box[]; parent?: readonly Box[] } = {},
) =>
  placeBar({
    element,
    bar: { width: 200, height: 30 },
    view: box(0, 0, 800, 600),
    gap: 4,
    ownText: () => own,
    parentText: () => parent,
  });

describe("placeBar (#1177)", () => {
  it("puts the bar above the element, at its left, when there's room", () => {
    expect(place(box(100, 200, 500, 300))).toEqual({ left: 100, top: 166 });
  });

  it("puts it below an element at the view's top, as on a Header in Mobile view", () => {
    const header = box(0, 0, 400, 60);
    expect(place(header, { own: [box(16, 20, 120, 40)] })).toEqual({ left: 0, top: 64 });
  });

  it("docks it to the view's top edge for an element taller than the view, clear of its text", () => {
    const section = box(0, -300, 800, 1200);
    expect(place(section, { own: [box(300, 100, 500, 140)] })).toEqual({ left: 0, top: 4 });
  });

  it("goes to the other corner, or the bottom edge, when the text is at the top left", () => {
    const section = box(0, -300, 800, 1200);
    expect(place(section, { own: [box(0, 0, 300, 40)] })).toEqual({ left: 600, top: 4 });
    expect(place(section, { own: [box(0, 0, 800, 40)] })).toEqual({ left: 0, top: 566 });
  });

  it("goes below a nested element when above covers its parent's text", () => {
    // A Button under a Heading, in a column with room below.
    const button = box(100, 200, 260, 240);
    expect(place(button, { parent: [box(100, 150, 500, 190)] })).toEqual({ left: 100, top: 244 });
  });

  it("stays above, over the parent's text, when below covers it too", () => {
    const button = box(100, 200, 260, 240);
    const parent = [box(100, 150, 500, 190), box(100, 250, 500, 290), box(0, 0, 800, 40)];
    expect(place(button, { parent: [...parent, box(0, 560, 800, 600)] })).toEqual({
      left: 100,
      top: 166,
    });
  });

  it("covers as little of the element's text as it can when its text fills the view", () => {
    const text = box(0, -100, 800, 900);
    const lines = [box(0, 0, 800, 300), box(0, 300, 800, 580), box(0, 590, 700, 600)];
    expect(place(text, { own: lines })).toEqual({ left: 600, top: 566 });
  });

  it("leaves the bar of an element wholly out of view where Puck puts it", () => {
    // Above the view (the Header, scrolled to the Footer), and below it.
    expect(place(box(0, -2000, 800, -1940))).toBeNull();
    expect(place(box(0, 600, 800, 700))).toBeNull();
    expect(place(box(0, -60, 800, 1))).not.toBeNull();
  });

  it("keeps the bar inside the view's sides", () => {
    expect(place(box(700, 200, 790, 300))).toEqual({ left: 600, top: 166 });
    expect(place(box(-50, 200, 100, 300))).toEqual({ left: 0, top: 166 });
  });

  it("keeps the bar inside the part of the page the canvas shows, at its left edge when narrower (#1850)", () => {
    const shown = (element: Box, view: Box) =>
      placeBar({
        element,
        bar: { width: 200, height: 30 },
        view,
        gap: 4,
        ownText: () => [],
        parentText: () => [],
      });
    // The canvas scrolled sideways to show the page from 300 to 600: a Text from 100 to 700 has its
    // bar from the part's left; one ending at 550 has it end there.
    expect(shown(box(100, 200, 700, 300), box(300, 0, 600, 600))).toEqual({ left: 300, top: 166 });
    expect(shown(box(450, 200, 550, 300), box(300, 0, 600, 600))).toEqual({ left: 400, top: 166 });
    // A part narrower than the bar, where its range would go below its left edge: at that edge.
    expect(shown(box(100, 200, 700, 300), box(300, 0, 450, 600))).toEqual({ left: 300, top: 166 });
    // Wholly out of the part, to either side: left where Puck puts it, as out of view up or down.
    expect(shown(box(0, 200, 300, 300), box(300, 0, 600, 600))).toBeNull();
    expect(shown(box(600, 200, 900, 300), box(300, 0, 600, 600))).toBeNull();
  });

  it("reads no text when the bar fits above the element", () => {
    const ownText = vi.fn(() => []);
    const parentText = vi.fn(() => []);
    placeBar({
      element: box(100, 200, 500, 300),
      bar: { width: 200, height: 30 },
      view: box(0, 0, 800, 600),
      gap: 4,
      ownText,
      parentText,
    });
    expect(ownText).not.toHaveBeenCalled();
    expect(parentText).toHaveBeenCalledTimes(1);
  });

  it("puts the bar at the view's top in a view shorter than it", () => {
    const placed = placeBar({
      element: box(0, 0, 100, 10),
      bar: { width: 200, height: 30 },
      view: box(0, 0, 800, 20),
      gap: 4,
      ownText: () => [],
      parentText: () => [],
    });
    expect(placed).toEqual({ left: 0, top: 0 });
  });
});

describe("textLines (#1177)", () => {
  /** Each text's lines, as the canvas would draw them. */
  let drawn: Record<string, DOMRect[]> = {};

  beforeEach(() => {
    vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) {
      return (drawn[this.startContainer.textContent ?? ""] ?? []) as unknown as DOMRectList;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    drawn = {};
    document.body.replaceChildren();
  });

  /** `selector`'s element, drawn over `rect`. */
  const at = (selector: string, rect: DOMRect) => {
    const element = document.querySelector(selector);
    if (element === null) throw new Error(`no ${selector}`);
    element.getBoundingClientRect = () => rect;
    return element;
  };

  it("gives each line of the texts in an element, leaving out blank ones and the selected element's", () => {
    document.body.innerHTML =
      "<section><h2>Our menu</h2> <div data-own><p>Eggs</p></div><p>Tea</p></section>";
    drawn = {
      "Our menu": [new DOMRect(0, 0, 200, 30), new DOMRect(0, 30, 0, 0)],
      Eggs: [new DOMRect(0, 40, 50, 20)],
      Tea: [new DOMRect(0, 70, 40, 20), new DOMRect(0, 90, 30, 20)],
    };
    const section = at("section", new DOMRect(0, 0, 800, 600));
    const own = at("[data-own]", new DOMRect(0, 40, 800, 20));

    expect(textLines(section, own).map((line) => line.top)).toEqual([0, 70, 90]);
    expect(textLines(own).map((line) => line.top)).toEqual([40]);
  });

  it("leaves out text no one sees: hidden, see-through, or outside the element's box", () => {
    document.body.innerHTML =
      "<section><p>Shown</p><p class='other-slide'>Next slide</p><p>Cut off</p></section>";
    drawn = {
      Shown: [new DOMRect(10, 10, 100, 20)],
      "Next slide": [new DOMRect(10, 40, 100, 20)],
      // Half outside the section, which clips it.
      "Cut off": [new DOMRect(10, 190, 100, 20), new DOMRect(10, 260, 100, 20)],
    };
    const section = at("section", new DOMRect(0, 0, 800, 200));
    const slide = document.querySelector<HTMLElement>(".other-slide");
    if (slide === null) throw new Error("no slide");
    slide.checkVisibility = () => false;

    expect(textLines(section)).toEqual([
      { left: 10, top: 10, right: 110, bottom: 30 },
      { left: 10, top: 190, right: 110, bottom: 200 },
    ]);
  });
});

describe("followPlacement (#1177)", () => {
  /** How far `bar`'s transform moves it. */
  const movedBy = (bar: HTMLElement) => {
    const [, x = "0", y = "0"] =
      /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(bar.style.transform) ?? [];
    return { x: Number(x), y: Number(y) };
  };

  /** The canvas's view, 800 × 600, and its element, under a 200 × 30 bar Puck puts above it. */
  function canvas(element: DOMRect, text: DOMRect[] = []) {
    document.body.innerHTML =
      "<div data-puck-overlay><div class='_DraggableComponent-actions_1' style='top: -34px'><div class='bar'>Bar</div></div></div><div data-puck-component='a'><p>A</p></div>";
    const overlay = document.querySelector("[data-puck-overlay]");
    const bar = document.querySelector<HTMLElement>(".bar");
    const box = bar?.parentElement ?? null;
    const wrapper = document.querySelector("[data-puck-component]");
    if (overlay === null || bar === null || box === null || wrapper === null) {
      throw new Error("no canvas");
    }
    const placed = { element };
    overlay.getBoundingClientRect = () => placed.element;
    wrapper.getBoundingClientRect = () => placed.element;
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 800,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, "clientHeight", {
      value: 600,
      configurable: true,
    });
    Object.defineProperty(bar, "offsetHeight", { value: 30, configurable: true });
    Object.defineProperty(bar, "offsetWidth", { value: 200, configurable: true });
    // Where Puck puts the bar, moved by its transform, as a browser measures it.
    const measured = vi.fn(() => {
      const { x, y } = movedBy(bar);
      const top = Number.parseFloat(box.style.top);
      return new DOMRect(placed.element.left + x, placed.element.top + top + y, 200, 30);
    });
    bar.getBoundingClientRect = measured;
    const texts = vi
      .spyOn(Range.prototype, "getClientRects")
      .mockImplementation(() => text as unknown as DOMRectList);
    return { overlay, bar, box, wrapper, placed, measured, texts };
  }
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("moves a bar that would sit on its element's text, and keeps it there without taking the move away", async () => {
    // A Header at the view's top: no room above, so below it.
    const { overlay, bar, wrapper, measured } = canvas(new DOMRect(0, 0, 800, 60));
    const stop = followPlacement(bar, overlay, wrapper);
    await settled();
    expect(bar.style.transform).toBe("translate(0px, 98px)");

    // Placed again: measured with its move, which stays. Measured twice the first time: again
    // once its width is capped (#1849).
    window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(bar.style.transform).toBe("translate(0px, 98px)");
    expect(measured).toHaveBeenCalledTimes(3);

    stop();
    expect(bar.style.transform).toBe("");
  });

  it("reads the texts again once a box inside the page scrolls them (#1667)", async () => {
    // As tall as the view, so the bar goes over it, where its text leaves room.
    const { overlay, bar, wrapper, texts } = canvas(new DOMRect(0, 0, 800, 600));
    const stop = followPlacement(bar, overlay, wrapper);
    await settled();
    const reads = texts.mock.calls.length;
    window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(texts).toHaveBeenCalledTimes(reads);
    wrapper.dispatchEvent(new Event("scroll"));
    await settled();
    expect(texts.mock.calls.length).toBeGreaterThan(reads);
    stop();
  });

  it("keeps the bar no wider than the page at the zoom shown, from those alone (#1849)", async () => {
    const { overlay, bar, wrapper, measured } = canvas(new DOMRect(0, 200, 800, 100));
    const stop = followPlacement(bar, overlay, wrapper);
    await settled();
    // The 800 px view, less a 4 px gap each side, in the bar's own pixels at 100%; as wide as
    // what it holds up to that, not shrunk to the box it's placed in.
    expect(bar.style.maxWidth).toBe("792px");
    expect(bar.style.width).toBe("max-content");

    // At 62%, the bar drawn at 1 / 0.62 its size to keep its size on screen: the cap is in its own
    // pixels, so it holds what fits the page's 800 px once scaled.
    measured.mockImplementation(() => new DOMRect(0, 166, 200 / 0.62, 30 / 0.62));
    window.dispatchEvent(new Event("resize"));
    await settled();
    expect(bar.style.maxWidth).toBe(`${Math.floor(800 * 0.62 - 8)}px`);

    // What the bar holds doesn't move its cap: wider or narrower, the page and the zoom are as
    // they were (bold pressed, a colour chosen).
    Object.defineProperty(bar, "offsetWidth", { value: 300, configurable: true });
    measured.mockImplementation(() => new DOMRect(0, 166, 300 / 0.62, 30 / 0.62));
    window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(bar.style.maxWidth).toBe(`${Math.floor(800 * 0.62 - 8)}px`);

    stop();
    expect(bar.style.maxWidth).toBe("");
    expect(bar.style.width).toBe("");
  });

  it("settles when the bar's own width brings the page a scrollbar, at its width with it (#1886)", async () => {
    const { overlay, bar, wrapper } = canvas(new DOMRect(0, 200, 800, 100));
    // The page's width with a scrollbar while the bar is capped wider than 780 px, as the bar's
    // width makes the page overflow; without one when it's narrower.
    Object.defineProperty(document.documentElement, "clientWidth", {
      get: () => ((Number.parseFloat(bar.style.maxWidth) || 0) > 780 ? 785 : 800),
      configurable: true,
    });
    const caps: string[] = [];
    const stop = followPlacement(bar, overlay, wrapper);
    for (let each = 0; each < 5; each += 1) {
      await settled();
      caps.push(bar.style.maxWidth);
      window.dispatchEvent(new Event("scroll"));
    }
    // Capped from 800 at first; from 785 once the scrollbar showed, and kept there when it goes:
    // never back to 792, which would bring it again (it flip-flopped 792, 777, 792…).
    expect(caps).toEqual(["792px", "777px", "777px", "777px", "777px"]);

    // Another width of the frame (another device) starts afresh.
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 700,
      configurable: true,
    });
    const before = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: before - 100, configurable: true });
    window.dispatchEvent(new Event("resize"));
    await settled();
    expect(bar.style.maxWidth).toBe("692px");
    Object.defineProperty(window, "innerWidth", { value: before, configurable: true });
    stop();
  });

  it("places a bar its cap wraps by its wrapped size, on its first placing (#1849)", async () => {
    // An element at the view's foot: its bar goes above it, so where depends on its height.
    const { overlay, bar, wrapper, measured } = canvas(new DOMRect(0, 500, 800, 100));
    // A bar 1000 px wide on one row, 30 px tall; capped at the page's 792, it takes two rows.
    Object.defineProperty(bar, "offsetWidth", { value: 1000, configurable: true });
    measured.mockImplementation(() => {
      const { x, y } = movedBy(bar);
      const wrapped = bar.style.maxWidth !== "";
      return new DOMRect(x, 466 + y, wrapped ? 792 : 1000, wrapped ? 60 : 30);
    });
    followPlacement(bar, overlay, wrapper);
    await settled();
    expect(bar.style.maxWidth).toBe("792px");
    // Above the element by its two rows and the gap: 500 - 4 - 60.
    expect(bar.getBoundingClientRect().top).toBe(436);
  });

  it("moves the bar by its laid-out width's scale, not offsetWidth's rounded one (#1849)", async () => {
    // A Header at the view's top, as above: its bar goes 98 px down. Laid out 215.52 px wide,
    // which offsetWidth rounds to 216: at 100% the move is still exactly 98.
    const { overlay, bar, wrapper, measured } = canvas(new DOMRect(0, 0, 800, 60));
    Object.defineProperty(bar, "offsetWidth", { value: 216, configurable: true });
    measured.mockImplementation(() => new DOMRect(0, -34 + movedBy(bar).y, 215.52, 30));
    const computed = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
      element === bar ? ({ width: "215.52px" } as CSSStyleDeclaration) : computed(element),
    );
    followPlacement(bar, overlay, wrapper);
    await settled();
    expect(bar.style.transform).toBe("translate(0px, 98px)");
  });

  describe("while a zoom shows the page wider than the canvas (#1850)", () => {
    /**
     * The canvas's document in a frame, the page 800 px wide at 100%, in Puck's canvas 400 px wide
     * with a 24 px gutter either side, scrolled `scrollLeft` px; and a panel beside it that scrolls
     * too.
     */
    function inCanvas(element: DOMRect) {
      const parts = canvas(element);
      const scroller = document.createElement("div");
      scroller.style.overflowX = "auto";
      const scrolled = { left: 0 };
      // As a browser measures it: nothing once it's out of the page.
      Object.defineProperty(scroller, "clientWidth", {
        get: () => (scroller.isConnected ? 400 : 0),
      });
      Object.defineProperty(scroller, "scrollWidth", { value: 848 });
      Object.defineProperty(scroller, "scrollLeft", { get: () => scrolled.left });
      scroller.getBoundingClientRect = () =>
        scroller.isConnected ? new DOMRect(0, 0, 400, 600) : new DOMRect(0, 0, 0, 0);
      const frame = document.createElement("div");
      Object.defineProperty(frame, "offsetWidth", { value: 800 });
      frame.getBoundingClientRect = () => new DOMRect(24 - scrolled.left, 0, 800, 600);
      scroller.append(frame);
      const panel = document.createElement("div");
      document.body.append(scroller, panel);
      Object.defineProperty(window, "frameElement", { value: frame, configurable: true });
      /** Scrolls the canvas to `left`, as a person would. */
      const scrollTo = async (left: number) => {
        scrolled.left = left;
        scroller.dispatchEvent(new Event("scroll"));
        await settled();
      };
      return { ...parts, panel, scrollTo, scroller, frame, scrolled };
    }

    afterEach(() => {
      Reflect.deleteProperty(window, "frameElement");
    });

    it("keeps the bar in the part that shows as the canvas scrolls, its cap still", async () => {
      // A Text from 300 to 700 on the page: Puck puts its bar at 300, past the 376 px that show.
      const { overlay, bar, wrapper } = inCanvas(new DOMRect(300, 200, 400, 100));
      followPlacement(bar, overlay, wrapper);
      await settled();
      // No wider than the narrowest part a scroll shows, 376 px less the gaps, wherever it's
      // scrolled: at the scroll's start, its end at the part's right edge.
      expect(bar.style.maxWidth).toBe("368px");
      expect(movedBy(bar)).toEqual({ x: 176 - 300, y: 0 });
      expect(bar.getBoundingClientRect().right).toBe(376);
    });

    it("moves the bar with a sideways scroll, to either end, its cap unchanged", async () => {
      const { overlay, bar, wrapper, scrollTo } = inCanvas(new DOMRect(300, 200, 400, 100));
      followPlacement(bar, overlay, wrapper);
      await settled();
      // Scrolled to the far right (448): the part shown is the page's 424 to 800, its left past
      // the Text's.
      await scrollTo(448);
      expect(movedBy(bar)).toEqual({ x: 124, y: 0 });
      expect(bar.style.maxWidth).toBe("368px");
      // And back to the start.
      await scrollTo(0);
      expect(movedBy(bar)).toEqual({ x: -124, y: 0 });
      expect(bar.style.maxWidth).toBe("368px");
    });

    it("finds the canvas again when Puck replaces it, and follows the new one's scroll", async () => {
      const { overlay, bar, wrapper, scroller, frame, scrolled } = inCanvas(
        new DOMRect(300, 200, 400, 100),
      );
      followPlacement(bar, overlay, wrapper);
      await settled();
      // Puck draws its canvas afresh around the same frame (a change of device and back),
      // scrolled to the far right.
      const replaced = document.createElement("div");
      replaced.style.overflowX = "auto";
      Object.defineProperty(replaced, "clientWidth", { value: 400 });
      Object.defineProperty(replaced, "scrollWidth", { value: 848 });
      Object.defineProperty(replaced, "scrollLeft", { get: () => scrolled.left });
      replaced.getBoundingClientRect = () => new DOMRect(0, 0, 400, 600);
      replaced.append(frame);
      scroller.replaceWith(replaced);
      scrolled.left = 448;
      replaced.dispatchEvent(new Event("scroll"));
      await settled();
      // As in the one it had: the part shown is the page's 424 to 800.
      expect(movedBy(bar)).toEqual({ x: 124, y: 0 });
      expect(bar.style.maxWidth).toBe("368px");
    });

    it("passes over a panel's scroll before measuring, and stops hearing the canvas's", async () => {
      const { overlay, bar, wrapper, measured, panel, scrollTo } = inCanvas(
        new DOMRect(300, 200, 400, 100),
      );
      const stop = followPlacement(bar, overlay, wrapper);
      await settled();
      measured.mockClear();
      panel.dispatchEvent(new Event("scroll"));
      await settled();
      expect(measured).not.toHaveBeenCalled();

      stop();
      await scrollTo(448);
      expect(measured).not.toHaveBeenCalled();
      expect(bar.style.transform).toBe("");
    });
  });

  it("places once for several scrolls in a task", async () => {
    const { overlay, bar, wrapper, measured } = canvas(new DOMRect(0, 200, 800, 100));
    followPlacement(bar, overlay, wrapper);
    await settled();
    measured.mockClear();

    for (let scroll = 0; scroll < 5; scroll += 1) window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(measured).toHaveBeenCalledTimes(1);
  });

  it("places the bar again when Puck moves its box, once, until it's stopped (#3090)", async () => {
    // An element at the view's top: no room above, so below it.
    const { overlay, bar, box, wrapper, measured } = canvas(new DOMRect(0, 0, 800, 60));
    const top = () => bar.getBoundingClientRect().top;
    const stop = followPlacement(bar, overlay, wrapper);
    await settled();
    const meant = top();
    measured.mockClear();

    // As Puck does for a bar it finds above the view, after this has placed it.
    box.style.top = "12px";
    await settled();
    expect(measured).toHaveBeenCalledTimes(1);
    expect(top()).toBe(meant);
    // Its own move doesn't start it again.
    measured.mockClear();
    await settled();
    await settled();
    expect(measured).not.toHaveBeenCalled();

    stop();
    box.style.top = "-34px";
    await settled();
    expect(measured).not.toHaveBeenCalled();
    expect(bar.style.transform).toBe("");
  });

  it("hides the bar of an element out of view, where Puck puts it, until it's back (#1667)", async () => {
    const { overlay, bar, wrapper, placed } = canvas(new DOMRect(0, 0, 800, 60));
    const stop = followPlacement(bar, overlay, wrapper);
    await settled();
    expect(bar.style.transform).not.toBe("");
    expect(bar.hasAttribute(OUT_OF_VIEW_ATTRIBUTE)).toBe(false);

    // Scrolled down to the Footer: the Header is above the view.
    placed.element = new DOMRect(0, -2000, 800, 60);
    window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(bar.style.transform).toBe("");
    expect(bar.hasAttribute(OUT_OF_VIEW_ATTRIBUTE)).toBe(true);

    // Just past the right edge: its bar, reaching back from it, would be over what's in view.
    placed.element = new DOMRect(810, 100, 200, 60);
    window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(bar.hasAttribute(OUT_OF_VIEW_ATTRIBUTE)).toBe(true);

    placed.element = new DOMRect(700, 100, 200, 60);
    window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(bar.hasAttribute(OUT_OF_VIEW_ATTRIBUTE)).toBe(false);
    placed.element = new DOMRect(810, 100, 200, 60);
    window.dispatchEvent(new Event("scroll"));
    await settled();
    stop();
    expect(bar.hasAttribute(OUT_OF_VIEW_ATTRIBUTE)).toBe(false);
  });

  it("keeps a hovered element's chip at its left, inside the page's right edge (#1667)", async () => {
    // Drawn at half size on screen, so its own pixels are half the page's.
    const { overlay, bar, placed } = canvas(new DOMRect(300, 100, 200, 60));
    const width = 100;
    bar.getBoundingClientRect = () =>
      // Reaching back from its element's left edge until it's placed.
      new DOMRect(placed.element.left - width + movedBy(bar).x / 2, 80, width, 15);
    const stop = keepChipInPage(bar, overlay);
    // At once, so it's never seen elsewhere.
    expect(bar.getBoundingClientRect().left).toBe(300);

    // The part of a picture at the row's edge, narrower than its name.
    placed.element = new DOMRect(760, 100, 40, 60);
    overlay.setAttribute("style", "left: 760px");
    await settled();
    expect(bar.getBoundingClientRect().right).toBe(800);

    stop();
    expect(bar.style.transform).toBe("");
  });

  it("reads the element's text once, until it changes", async () => {
    // Taller than the view: docked, over its text, so its text is read.
    const { overlay, bar, wrapper } = canvas(new DOMRect(0, -100, 800, 1000), [
      new DOMRect(0, 0, 300, 40),
    ]);
    followPlacement(bar, overlay, wrapper);
    await settled();
    const reads = vi.mocked(Range.prototype.getClientRects).mock.calls.length;
    expect(reads).toBeGreaterThan(0);

    window.dispatchEvent(new Event("scroll"));
    await settled();
    expect(vi.mocked(Range.prototype.getClientRects).mock.calls.length).toBe(reads);

    wrapper.querySelector("p")?.append("B");
    await settled();
    await settled();
    expect(vi.mocked(Range.prototype.getClientRects).mock.calls.length).toBeGreaterThan(reads);
  });
});

describe("onFrameScrolled (#1850, PR 1901's review)", () => {
  it("hears a scroll of what holds the canvas's frame, and passes over every other", () => {
    document.body.innerHTML =
      '<div id="canvas"><iframe title="page"></iframe></div><div id="panel"></div>';
    const frame = document.querySelector("iframe");
    const heard = vi.fn();
    const stop = onFrameScrolled(window, frame, heard);
    const scroll = (id: string) =>
      document.getElementById(id)?.dispatchEvent(new Event("scroll", { bubbles: false }));

    scroll("canvas");
    scroll("panel");
    stop();
    scroll("canvas");

    expect(heard).toHaveBeenCalledOnce();
    expect(onFrameScrolled(window, null, heard)()).toBeUndefined();
  });
});
