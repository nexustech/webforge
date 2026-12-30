// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCanvasScroll,
  ROOM_ABOVE,
  ROOM_BELOW,
  ROOM_BESIDE,
  revealOffset,
  revealSideways,
  visibleSideways,
} from "./canvas-scroll.js";

describe("revealOffset (#1176)", () => {
  // A view 600 px tall, with 48 px kept above an element and 16 below.
  const offset = (top: number, bottom: number) => revealOffset(top, bottom, 600, 48, 16);

  it("leaves a box that shows clear of its bar where it is", () => {
    expect(offset(48, 584)).toBe(0);
    expect(offset(200, 300)).toBe(0);
  });

  it("scrolls up to a box above the view, or under its bar, keeping the bar's room", () => {
    expect(offset(-900, -800)).toBe(-948);
    expect(offset(10, 100)).toBe(-38);
  });

  it("scrolls down to a box below the view until its bottom shows", () => {
    expect(offset(1000, 1100)).toBe(516);
    expect(offset(500, 650)).toBe(66);
  });

  it("shows the top of a box taller than the view", () => {
    expect(offset(1000, 3000)).toBe(952);
    expect(offset(100, 2000)).toBe(52);
  });
});

/** Element `id`, drawn from `top` to `bottom` of the view by its first child, as Puck wraps it. */
function element(id: string, top: number, bottom: number) {
  const wrapper = document.createElement("div");
  wrapper.setAttribute("data-puck-component", id);
  const drawn = document.createElement("section");
  drawn.getBoundingClientRect = () => new DOMRect(0, top, 800, bottom - top);
  wrapper.append(drawn);
  return wrapper;
}

describe("the canvas's scrolling (#1176)", () => {
  let scrollBy: ReturnType<typeof vi.spyOn>;
  let scrollTo: ReturnType<typeof vi.spyOn>;
  /** Lets the microtasks queued so far run: React's drawing of a change, then the first look. */
  const drawn = () => Promise.resolve();

  beforeEach(() => {
    vi.useFakeTimers();
    scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("scrolls an element below the view up into it once the change is drawn, without a frame", async () => {
    document.body.append(element("text-1", 2000, 2100));
    const scroll = createCanvasScroll(() => document);

    scroll.reveal("text-1");
    expect(scrollBy).not.toHaveBeenCalled();
    await drawn();

    expect(scrollBy).toHaveBeenCalledWith(0, 2100 - (window.innerHeight - ROOM_BELOW));
  });

  it("measures an element where the change that selected it draws it, not where it was", async () => {
    // An undo moves a section back two places and selects it: React draws the move after the app
    // has asked for the reveal, in a microtask queued first.
    const section = element("section-1", 1500, 1900);
    document.body.append(section);
    const scroll = createCanvasScroll(() => document);

    queueMicrotask(() => {
      section.replaceWith(element("section-1", 700, 1100));
    });
    scroll.reveal("section-1");
    await drawn();

    expect(scrollBy).toHaveBeenCalledWith(0, 1100 - (window.innerHeight - ROOM_BELOW));
  });

  it("keeps the selection bar's room above an element under the view's top", async () => {
    document.body.append(element("hero-1", 10, 300));

    createCanvasScroll(() => document).reveal("hero-1");
    await drawn();

    expect(scrollBy).toHaveBeenCalledWith(0, 10 - ROOM_ABOVE);
  });

  it("shows an element that moved inside the box scrolling around it, the page still (#1667)", async () => {
    const row = document.createElement("div");
    row.style.overflowX = "auto";
    Object.defineProperty(row, "clientWidth", { value: 400 });
    Object.defineProperty(row, "clientHeight", { value: 4000 });
    const inRow = vi.fn();
    row.scrollBy = inRow;
    const moved = element("p1", 2000, 2100);
    const drawnAt = moved.firstElementChild;
    if (drawnAt !== null) drawnAt.getBoundingClientRect = () => new DOMRect(500, 2000, 100, 100);
    row.append(moved);
    document.body.append(row);
    const scroll = createCanvasScroll(() => document);

    scroll.revealMoved("p1");
    expect(inRow).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(inRow).toHaveBeenCalledExactlyOnceWith({ left: 200, top: 0, behavior: "instant" });
    expect(scrollBy).not.toHaveBeenCalled();

    // Chosen from outside the canvas: in the row first, then the page.
    scroll.reveal("p1");
    await drawn();
    expect(inRow).toHaveBeenCalledTimes(2);
    expect(scrollBy).toHaveBeenCalledTimes(1);

    scroll.revealMoved("p1");
    scroll.cancel();
    vi.runAllTimers();
    expect(inRow).toHaveBeenCalledTimes(2);
  });

  it("leaves an element that shows already where it is", async () => {
    document.body.append(element("text-1", 200, 300));

    createCanvasScroll(() => document).reveal("text-1");
    await drawn();

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("opens a page at its top at once, then shows the element selected on it once it is drawn", async () => {
    const scroll = createCanvasScroll(() => document);

    scroll.toTop();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    scroll.reveal("text-9");
    await drawn();
    expect(scrollBy).not.toHaveBeenCalled();

    // The new page draws it a moment later.
    document.body.append(element("text-9", 1500, 1600));
    vi.advanceTimersByTime(16);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops looking for an element that never comes, and forgets the page before's", async () => {
    const scroll = createCanvasScroll(() => document);

    scroll.reveal("gone");
    await drawn();
    vi.advanceTimersByTime(2000);
    expect(vi.getTimerCount()).toBe(0);

    // Another page shown drops an element still to show from the one before.
    scroll.reveal("old");
    scroll.toTop();
    document.body.append(element("old", 2000, 2100));
    await drawn();
    vi.advanceTimersByTime(100);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("shows only the latest element selected", async () => {
    const scroll = createCanvasScroll(() => document);
    document.body.append(element("text-1", 2000, 2100));

    // Before the first one's first look, and while an earlier one is still to come.
    scroll.reveal("text-1");
    scroll.reveal("new-section");
    await drawn();
    expect(scrollBy).not.toHaveBeenCalled();
    scroll.reveal("text-1");
    await drawn();
    expect(scrollBy).toHaveBeenCalledTimes(1);

    document.body.append(element("new-section", 3000, 3100));
    vi.advanceTimersByTime(100);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it("after a zoom, moves down only to an element none of which shows (#1834)", async () => {
    document.body.append(element("section-1", -200, 300), element("text-1", 2000, 2100));
    const scroll = createCanvasScroll(() => document);

    // A tall section that still shows stays where the zoom left it.
    scroll.reveal("section-1", 2);
    await drawn();
    expect(scrollBy).not.toHaveBeenCalled();
    scroll.reveal("text-1", 2);
    await drawn();
    expect(scrollBy).toHaveBeenCalledWith(0, 2100 - (window.innerHeight - ROOM_BELOW));
  });

  it("keeps a selection's full reveal through a zoom before it's drawn (#1834)", async () => {
    document.body.append(element("section-1", -200, 300));
    const scroll = createCanvasScroll(() => document);

    // Selected from Layers, then zoomed at once: the section's top still shows, under its bar.
    scroll.reveal("section-1");
    scroll.reveal("section-1", 2);
    await drawn();
    expect(scrollBy).toHaveBeenCalledWith(0, -200 - ROOM_ABOVE);
  });

  it("does nothing without a canvas, or once cancelled", async () => {
    createCanvasScroll(() => undefined).reveal("text-1");
    createCanvasScroll(() => undefined).toTop();
    await drawn();
    expect(vi.getTimerCount()).toBe(0);

    document.body.append(element("text-1", 2000, 2100));
    const scroll = createCanvasScroll(() => document);
    scroll.reveal("text-1");
    scroll.cancel();
    await drawn();
    vi.advanceTimersByTime(100);
    expect(scrollBy).not.toHaveBeenCalled();
  });
});

/**
 * Puck's canvas, 400 px wide from x = 300 on screen, scrolled so the frame inside it starts at
 * x = 100: a page 1280 px wide at 200%, 2560 px on screen, or one that fits when `scrolls` is false.
 */
function canvas(scrolls = true) {
  const scroller = document.createElement("div");
  scroller.style.overflowX = "auto";
  Object.defineProperty(scroller, "clientWidth", { value: 400 });
  Object.defineProperty(scroller, "scrollWidth", { value: scrolls ? 2560 : 400 });
  scroller.getBoundingClientRect = () => new DOMRect(300, 0, 400, 600);
  const scrollBy = vi.fn();
  scroller.scrollBy = scrollBy;
  const frame = document.createElement("div");
  Object.defineProperty(frame, "offsetWidth", { value: 1280 });
  frame.getBoundingClientRect = () => new DOMRect(100, 0, scrolls ? 2560 : 400, 600);
  scroller.append(frame);
  document.body.append(scroller);
  return { frame, scrollBy };
}

describe("the canvas's sideways scrolling (#1834)", () => {
  afterEach(() => {
    // The frame one test puts the canvas's document in.
    Reflect.deleteProperty(window, "frameElement");
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("scrolls just far enough to an element off to the right, at the zoom", () => {
    const { frame, scrollBy } = canvas();
    // From 1100 to 1250 px on the page: 2300 to 2600 on screen, 2000 to 2300 into the canvas.
    revealSideways(frame, 1100, 1250);
    expect(scrollBy).toHaveBeenCalledWith(2300 - (400 - ROOM_BESIDE), 0);
  });

  it("scrolls back to an element off to the left, keeping the room beside it", () => {
    const { frame, scrollBy } = canvas();
    // From 10 to 60 px: 120 to 220 on screen, -180 to -80 into the canvas.
    revealSideways(frame, 10, 60);
    expect(scrollBy).toHaveBeenCalledWith(-180 - ROOM_BESIDE, 0);
  });

  it("leaves an element in view where it is", () => {
    const { frame, scrollBy } = canvas();
    // From 200 to 280 px: 500 to 660 on screen, 200 to 360 into the canvas.
    revealSideways(frame, 200, 280);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("shows the left edge of an element wider than the canvas", () => {
    const { frame, scrollBy } = canvas();
    // From 600 to 1200 px: 1300 to 2500 on screen, 1000 to 2200 into the canvas.
    revealSideways(frame, 600, 1200);
    expect(scrollBy).toHaveBeenCalledWith(1000 - ROOM_BESIDE, 0);
  });

  it("after a zoom, leaves an element some of which shows, and brings one that's out just in", () => {
    const { frame, scrollBy } = canvas();
    // From 50 to 700 px: 200 to 1500 on screen, -100 to 1200 into the canvas, filling it.
    revealSideways(frame, 50, 700, true);
    // From 120 to 200 px: 340 to 500 on screen, 40 to 200 into the canvas.
    revealSideways(frame, 120, 200, true);
    expect(scrollBy).not.toHaveBeenCalled();
    // Wholly off to the right: as without the zoom, just far enough.
    revealSideways(frame, 1100, 1250, true);
    expect(scrollBy).toHaveBeenCalledWith(2300 - (400 - ROOM_BESIDE), 0);
  });

  it("does nothing when the page fits the canvas, as at Fit, whatever scrolls further out", () => {
    const { frame, scrollBy } = canvas(false);
    const outer = document.createElement("div");
    outer.style.overflowX = "auto";
    Object.defineProperty(outer, "clientWidth", { value: 400 });
    Object.defineProperty(outer, "scrollWidth", { value: 2000 });
    const outerScrollBy = vi.fn();
    outer.scrollBy = outerScrollBy;
    outer.append(...document.body.children);
    document.body.append(outer);

    revealSideways(frame, 1100, 1250);
    expect(scrollBy).not.toHaveBeenCalled();
    expect(outerScrollBy).not.toHaveBeenCalled();
  });

  it("scrolls sideways too when revealing an element in the canvas's frame", async () => {
    vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    const { frame, scrollBy } = canvas();
    Object.defineProperty(window, "frameElement", { value: frame, configurable: true });
    const shown = element("button-1", 100, 200);
    const drawn = shown.firstElementChild;
    if (drawn !== null) drawn.getBoundingClientRect = () => new DOMRect(1100, 100, 150, 100);
    document.body.append(shown);

    createCanvasScroll(() => document).reveal("button-1");
    await Promise.resolve();
    expect(window.scrollBy).not.toHaveBeenCalled();
    expect(scrollBy).toHaveBeenCalledWith(2300 - (400 - ROOM_BESIDE), 0);
  });
});

describe("after a chosen zoom, the reveal waits for the canvas to show it (#1843)", () => {
  /** The frame's width on screen: 1280 px shown at 1 until the zoom is drawn. */
  let onScreen = 1280;
  /** The animation frames asked for and not cancelled, run by {@link nextFrame}. */
  let frames: Map<number, FrameRequestCallback>;
  let scrollBy: ReturnType<typeof vi.spyOn>;
  const drawn = () => Promise.resolve();
  const nextFrame = () => {
    const due = [...frames.values()];
    frames.clear();
    for (const run of due) run(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    onScreen = 1280;
    frames = new Map();
    let id = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
      id += 1;
      frames.set(id, run);
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((cancelled) => {
      frames.delete(cancelled);
    });
    scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    // The canvas's document in a frame 1280 px wide, shown at `onScreen` px.
    const frame = document.createElement("div");
    Object.defineProperty(frame, "offsetWidth", { value: 1280 });
    frame.getBoundingClientRect = () => new DOMRect(0, 0, onScreen, 600);
    Object.defineProperty(window, "frameElement", { value: frame, configurable: true });
    // Below the view, so a reveal scrolls to it.
    document.body.append(element("text-1", 2000, 2100));
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(window, "frameElement");
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("measures nothing at the old zoom, and only a frame after the new one shows", async () => {
    const scroll = createCanvasScroll(() => document);

    scroll.reveal("text-1", 2);
    await drawn();
    vi.advanceTimersByTime(3 * 16);
    expect(frames.size).toBe(0);
    expect(scrollBy).not.toHaveBeenCalled();

    // The render that draws the zoom.
    onScreen = 2560;
    vi.advanceTimersByTime(16);
    expect(frames.size).toBe(1);
    expect(scrollBy).not.toHaveBeenCalled();

    nextFrame();
    expect(scrollBy).toHaveBeenCalledTimes(1);
    // The timer racing the frame is stopped: nothing measures again.
    vi.advanceTimersByTime(100);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("looks on a timer when the frame never comes, as behind other windows", async () => {
    onScreen = 2560;
    createCanvasScroll(() => document).reveal("text-1", 2);
    await drawn();
    expect(frames.size).toBe(1);
    expect(scrollBy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(16);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("looks anyway after about a second when the zoom never shows", async () => {
    createCanvasScroll(() => document).reveal("text-1", 2);
    await drawn();
    vi.advanceTimersByTime(59 * 16);
    expect(scrollBy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2 * 16);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it("after two zooms in a row, waits for the second, never measuring at the first", async () => {
    const scroll = createCanvasScroll(() => document);

    // Ctrl+= pressed twice before the first zoom is drawn.
    scroll.reveal("text-1", 1.5);
    await drawn();
    vi.advanceTimersByTime(16);
    scroll.reveal("text-1", 2);
    await drawn();

    onScreen = 1920;
    vi.advanceTimersByTime(3 * 16);
    nextFrame();
    expect(frames.size).toBe(0);
    expect(scrollBy).not.toHaveBeenCalled();

    onScreen = 2560;
    vi.advanceTimersByTime(16);
    nextFrame();
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it("stops waiting for the zoom, or for the frame after it, once cancelled or replaced", async () => {
    const scroll = createCanvasScroll(() => document);

    scroll.reveal("text-1", 2);
    await drawn();
    scroll.cancel();
    onScreen = 2560;
    vi.advanceTimersByTime(100);
    expect(scrollBy).not.toHaveBeenCalled();

    // Waiting for the frame: a page shown instead drops it, the frame and its timer.
    scroll.reveal("text-1", 2);
    await drawn();
    expect(frames.size).toBe(1);
    scroll.toTop();
    expect(frames.size).toBe(0);
    vi.advanceTimersByTime(100);
    expect(scrollBy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("measures a reveal with no zoom chosen at once, as before", async () => {
    createCanvasScroll(() => document).reveal("text-1");
    await drawn();
    expect(frames.size).toBe(0);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });
});

/**
 * Puck's canvas, 400 px wide from x = 300 on screen, with its 24 px gutter either side of a page
 * 1280 px wide shown at `zoom`, scrolled `scrollLeft` px sideways; as at Fit when `zoom` is
 * `undefined`, the page fitting.
 */
function guttered(scrollLeft: number, zoom?: number) {
  const scroller = document.createElement("div");
  scroller.style.overflowX = "auto";
  const shown = zoom === undefined ? 352 : 1280 * zoom;
  Object.defineProperty(scroller, "clientWidth", { value: 400 });
  Object.defineProperty(scroller, "scrollWidth", { value: Math.max(400, shown + 48) });
  Object.defineProperty(scroller, "scrollLeft", { value: scrollLeft });
  scroller.getBoundingClientRect = () => new DOMRect(300, 0, 400, 600);
  const frame = document.createElement("div");
  Object.defineProperty(frame, "offsetWidth", { value: 1280 });
  frame.getBoundingClientRect = () => new DOMRect(300 + 24 - scrollLeft, 0, shown, 600);
  scroller.append(frame);
  document.body.append(scroller);
  return frame;
}

describe("the part of the page the canvas shows across (#1850)", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("is none at Fit, where all of the page's width shows", () => {
    expect(visibleSideways(guttered(0))).toBeNull();
  });

  it("at 100%, gives the part shown, past the page's left edge at the scroll's start", () => {
    // The gutter shows first: the page's 376 px from its left edge.
    expect(visibleSideways(guttered(0, 1))).toEqual({ left: -24, right: 376, narrowest: 376 });
    // In the middle, the canvas's 400 px; at the far end, the gutter again.
    expect(visibleSideways(guttered(500, 1))).toEqual({ left: 476, right: 876, narrowest: 376 });
    expect(visibleSideways(guttered(928, 1))).toEqual({ left: 904, right: 1304, narrowest: 376 });
  });

  it("at 200%, in the page's own pixels, the narrowest the same wherever it's scrolled", () => {
    expect(visibleSideways(guttered(0, 2))).toEqual({ left: -12, right: 188, narrowest: 188 });
    expect(visibleSideways(guttered(1000, 2))).toEqual({ left: 488, right: 688, narrowest: 188 });
    expect(visibleSideways(guttered(2208, 2))).toEqual({
      left: 1092,
      right: 1292,
      narrowest: 188,
    });
  });
});
