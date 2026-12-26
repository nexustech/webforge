import { describe, expect, it, vi } from "vitest";
import { siteLibrary } from "../catalogue/index.js";
import { openWindow, runBehaviour } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { renderNodesToHtml } from "../render-static.js";

// The "animate" behaviour (2.12, F-DS-5) on a page of three sections with an entrance: the first
// in view as the page loads, the others below it.

type Watcher = {
  readonly callback: (entries: { target: Element; isIntersecting: boolean }[]) => void;
  readonly observed: Set<Element>;
  readonly options: IntersectionObserverInit | undefined;
  /** Whether the page was marked when the observer was made. */
  readonly markedFirst: boolean;
  /** The sections shown when the observer was made. */
  readonly shownFirst: readonly string[];
};

/** Three sections that fade in, by hand. */
const FADING = ["top", "middle", "bottom"]
  .map((id) => `<section id="${id}" data-wf-entrance="fade"></section>`)
  .join("");

/**
 * Runs `animate.js` on a page of three sections, `html` (named top, middle and bottom in order
 * where they have no id); `reduced` for a visitor who prefers less motion, `loading` with the
 * site's stylesheet still loading.
 */
function page({ reduced = false, observer = true, loading = false, html = FADING } = {}) {
  const happy = openWindow({ width: 1024, height: 768 });
  const window = happy as unknown as typeof globalThis;
  const { document } = window;
  document.body.innerHTML = html;
  document.querySelectorAll("section").forEach((section, index) => {
    section.id ||= ["top", "middle", "bottom"][index] ?? "";
  });
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  Object.defineProperty(stylesheet, "sheet", { value: loading ? null : {}, configurable: true });
  document.head.append(stylesheet);
  ["top", "middle", "bottom"].forEach((id, index) => {
    const section = document.getElementById(id);
    if (section !== null) {
      section.getBoundingClientRect = () => new window.DOMRect(0, index * 900, 1024, 600);
    }
  });
  window.matchMedia = ((query: string) => ({
    matches: reduced && query.includes("reduce"),
  })) as typeof window.matchMedia;
  const watchers: Watcher[] = [];
  class FakeObserver {
    constructor(callback: Watcher["callback"], options?: IntersectionObserverInit) {
      watchers.push({
        callback,
        observed: this.observed,
        options,
        markedFirst: document.documentElement.hasAttribute("data-wf-animate"),
        shownFirst: [...document.querySelectorAll("[data-wf-shown]")].map((each) => each.id),
      });
    }
    readonly observed = new Set<Element>();
    observe(target: Element) {
      this.observed.add(target);
    }
    unobserve(target: Element) {
      this.observed.delete(target);
    }
  }
  runBehaviour("animate", window, { IntersectionObserver: observer ? FakeObserver : undefined });
  const shown = () => [...document.querySelectorAll("[data-wf-shown]")].map((each) => each.id);
  const done = () => [...document.querySelectorAll("[data-wf-done]")].map((each) => each.id);
  const marked = () => document.documentElement.hasAttribute("data-wf-animate");
  return { window, document, watchers, shown, done, marked, stylesheet };
}

/** An animation on the page, still running: on `target`, or on the element `moving` is given. */
type Running = {
  playState: string;
  endTime: number;
  target?: Element;
  /** For a transition, what puts it at its end, and what it changes (its opacity unless said). */
  finish?: () => void;
  property?: string;
};

/** An animation that ends, still running, as `getAnimations` gives it. */
const finite = (target?: Element): Running => ({
  playState: "running",
  endTime: 700,
  ...(target === undefined ? {} : { target }),
});

/**
 * The page's animations, as `document.getAnimations()` gives them (happy-dom runs no transitions),
 * each on `element` unless it names its own target: the list returned, which a test empties as
 * they end. Returns the list and how often the page's animations were read.
 */
function moving(element: Element, animations: Running[]): Running[] & { reads: number } {
  const list = Object.assign(animations, { reads: 0 });
  Object.defineProperty(element.ownerDocument, "getAnimations", {
    configurable: true,
    value: () => {
      list.reads += 1;
      return list.map(({ playState, endTime, target = element, finish, property = "opacity" }) => ({
        playState,
        ...(finish === undefined ? {} : { transitionProperty: property, finish }),
        effect: { target, getComputedTiming: () => ({ endTime }) },
      }));
    },
  });
  return list;
}

describe("entrance animations on the exported page (2.12, F-DS-5)", () => {
  it("shows what is already in view before marking the page, so it never disappears", () => {
    const { watchers, shown, done, marked, document } = page();

    expect(marked()).toBe(true);
    expect(shown()).toEqual(["top"]);
    // Shown without moving: done at once, so it has no delay.
    expect(done()).toEqual(["top"]);
    const [watcher] = watchers;
    // The page was marked after the first section was shown, and only the others wait.
    expect(watcher?.markedFirst).toBe(true);
    expect(watcher?.shownFirst).toEqual(["top"]);
    expect([...(watcher?.observed ?? [])].map((each) => each.id)).toEqual(["middle", "bottom"]);
    // Sliding in can't widen the page.
    expect(document.documentElement.style.overflowX).toBe("clip");
  });

  it("shows each of the others once, as soon as any of it scrolls into view", () => {
    const { watchers, shown, document } = page();
    const [watcher] = watchers;
    const middle = document.getElementById("middle");
    if (watcher === undefined || middle === null) throw new Error("not set up");

    // No margin into the view: what ends the page, never far up it, still comes in (#382 review).
    expect(watcher.options?.rootMargin).toBeUndefined();
    expect(watcher.options?.threshold).toBe(0);
    watcher.callback([{ target: middle, isIntersecting: false }]);
    expect(shown()).toEqual(["top"]);
    watcher.callback([{ target: middle, isIntersecting: true }]);

    expect(shown()).toEqual(["top", "middle"]);
    expect(watcher.observed.has(middle)).toBe(false);
  });

  it("ends an element's delay once it has moved in, so later changes don't wait", () => {
    const { window, watchers, done, document } = page();
    const [watcher] = watchers;
    const middle = document.getElementById("middle");
    const inside = document.createElement("span");
    middle?.append(inside);
    if (watcher === undefined || middle === null) throw new Error("not set up");
    watcher.callback([{ target: middle, isIntersecting: true }]);
    expect(done()).toEqual(["top"]);

    // Not for a transition inside it while it still moves in itself.
    const own = moving(middle, [finite()]);
    inside.dispatchEvent(new window.Event("transitionend", { bubbles: true }));
    expect(done()).toEqual(["top"]);
    own.length = 0;
    middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));

    expect(done()).toEqual(["top", "middle"]);
  });

  it("waits for its cards to come in before it is done, Lively's one after another (5.45)", () => {
    const { window, watchers, done, document } = page();
    const [watcher] = watchers;
    const middle = document.getElementById("middle");
    const card = document.createElement("div");
    middle?.append(card);
    if (watcher === undefined || middle === null) throw new Error("not set up");
    watcher.callback([{ target: middle, isIntersecting: true }]);

    // Its own transition ends while the last card is still coming in: not done yet.
    const running = moving(middle, [finite()]);
    middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));
    expect(done()).toEqual(["top"]);
    // The last card in: done.
    running.length = 0;
    card.dispatchEvent(new window.Event("transitionend", { bubbles: true }));

    expect(done()).toEqual(["top", "middle"]);
  });

  it("never waits on what moves for good, a marquee or a looping hover, inside it", () => {
    const { window, watchers, done, document } = page();
    const [watcher] = watchers;
    const middle = document.getElementById("middle");
    if (watcher === undefined || middle === null) throw new Error("not set up");
    watcher.callback([{ target: middle, isIntersecting: true }]);

    moving(middle, [{ playState: "running", endTime: Number.POSITIVE_INFINITY }]);
    middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));

    expect(done()).toEqual(["top", "middle"]);
  });

  it("never waits on what moves outside it, the section after it coming in", () => {
    const { window, watchers, done, document } = page();
    const [watcher] = watchers;
    const middle = document.getElementById("middle");
    const bottom = document.getElementById("bottom");
    if (watcher === undefined || middle === null || bottom === null) throw new Error("not set up");
    watcher.callback([{ target: middle, isIntersecting: true }]);

    moving(middle, [finite(bottom)]);
    middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));

    expect(done()).toEqual(["top", "middle"]);
  });

  it("stops looking once it's done, so a card's hover later costs nothing", () => {
    const { window, watchers, done, document } = page();
    const [watcher] = watchers;
    const middle = document.getElementById("middle");
    if (watcher === undefined || middle === null) throw new Error("not set up");
    watcher.callback([{ target: middle, isIntersecting: true }]);
    const running = moving(middle, []);
    middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));
    expect(done()).toEqual(["top", "middle"]);
    expect(running.reads).toBe(1);

    middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));

    expect(running.reads).toBe(1);
  });

  it("without the page's animations, is done when its own transition ends, as before 5.45", () => {
    const { window, watchers, done, document } = page();
    const [watcher] = watchers;
    const middle = document.getElementById("middle");
    const card = document.createElement("div");
    middle?.append(card);
    if (watcher === undefined || middle === null) throw new Error("not set up");
    Object.defineProperty(document, "getAnimations", { configurable: true, value: undefined });
    watcher.callback([{ target: middle, isIntersecting: true }]);

    card.dispatchEvent(new window.Event("transitionend", { bubbles: true }));
    expect(done()).toEqual(["top"]);
    middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));

    expect(done()).toEqual(["top", "middle"]);
  });

  it("is done after 2.5 s at most, whatever still moves or never ends", () => {
    vi.useFakeTimers();
    try {
      const { watchers, done, document } = page();
      const [watcher] = watchers;
      const middle = document.getElementById("middle");
      if (watcher === undefined || middle === null) throw new Error("not set up");
      watcher.callback([{ target: middle, isIntersecting: true }]);
      const finish = vi.fn();
      const finishOwn = vi.fn();
      moving(middle, [
        finite(),
        { ...finite(), finish },
        { ...finite(), property: "width", finish: finishOwn },
      ]);

      vi.advanceTimersByTime(2499);
      expect(done()).toEqual(["top"]);
      expect(finish).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(done()).toEqual(["top", "middle"]);
      // A transition stuck part-way is put at its end, or it would stay hidden (#2153); one of the
      // owner's own, a bar that fills, runs on.
      expect(finish).toHaveBeenCalledOnce();
      expect(finishOwn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("neither waits for an entrance inside it nor cuts it short (#2153)", () => {
    vi.useFakeTimers();
    try {
      const { window, watchers, done, document } = page();
      const [watcher] = watchers;
      const middle = document.getElementById("middle");
      if (watcher === undefined || middle === null) throw new Error("not set up");
      const inner = document.createElement("div");
      inner.setAttribute("data-wf-entrance", "fade");
      middle.append(inner);
      watcher.callback([{ target: middle, isIntersecting: true }]);
      const finish = vi.fn();
      const finishInner = vi.fn();
      const list = moving(middle, [
        { ...finite(), finish },
        { ...finite(inner), finish: finishInner },
      ]);

      // Both stuck: its limit ends its own only.
      vi.advanceTimersByTime(2500);
      expect(done()).toEqual(["top", "middle"]);
      expect(finish).toHaveBeenCalledOnce();
      expect(finishInner).not.toHaveBeenCalled();

      // Its own over, it is done, whatever the one inside still does.
      middle.removeAttribute("data-wf-done");
      watcher.callback([{ target: middle, isIntersecting: true }]);
      list.shift();
      middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));
      expect(done()).toEqual(["top", "middle"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends no later transition once it's done, a card's hover say", () => {
    vi.useFakeTimers();
    try {
      const { window, watchers, done, document } = page();
      const [watcher] = watchers;
      const middle = document.getElementById("middle");
      if (watcher === undefined || middle === null) throw new Error("not set up");
      watcher.callback([{ target: middle, isIntersecting: true }]);
      const list = moving(middle, []);
      middle.dispatchEvent(new window.Event("transitionend", { bubbles: true }));
      expect(done()).toEqual(["top", "middle"]);

      const finish = vi.fn();
      list.push({ ...finite(), finish });
      vi.advanceTimersByTime(2500);

      expect(finish).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows everything for printing", () => {
    const { window, shown } = page();

    window.dispatchEvent(new window.Event("beforeprint"));

    expect(shown()).toEqual(["top", "middle", "bottom"]);
  });

  it("prints what is part-way in as it ends, not faint (#2153)", () => {
    const { window, watchers, done, document } = page();
    const [watcher] = watchers;
    const middle = document.getElementById("middle");
    if (watcher === undefined || middle === null) throw new Error("not set up");
    watcher.callback([{ target: middle, isIntersecting: true }]);
    const finish = vi.fn();
    moving(middle, [{ ...finite(), finish }]);

    window.dispatchEvent(new window.Event("beforeprint"));

    expect(finish).toHaveBeenCalledOnce();
    expect(done()).toEqual(["top", "middle", "bottom"]);
  });

  it("measures what is in view only once the stylesheet has loaded (#382 CI, WebKit)", () => {
    const { window, watchers, shown, marked, stylesheet } = page({ loading: true });

    // Unstyled, the page is short: nothing is measured, marked or hidden yet.
    expect(marked()).toBe(false);
    expect(watchers).toEqual([]);
    stylesheet.dispatchEvent(new window.Event("load"));

    expect(marked()).toBe(true);
    expect(shown()).toEqual(["top"]);
    expect(watchers).toHaveLength(1);
  });

  it("does nothing for a visitor who prefers less motion, or without an observer", () => {
    for (const options of [{ reduced: true }, { observer: false }]) {
      const { marked, shown, watchers } = page(options);

      expect(marked()).toBe(false);
      expect(shown()).toEqual([]);
      expect(watchers).toEqual([]);
    }
  });

  it("never hides the first section in view on a page that follows the theme (5.44, MO-1)", () => {
    const text = (id: string, props: Record<string, unknown> = {}) => ({
      type: "TextSection",
      props: { id, title: id, ...props },
    });
    const html = renderNodesToHtml(
      [text("top"), text("middle", { entrance: "none" }), text("bottom")],
      siteLibrary,
      { ...EDITOR_RENDER_CONTEXT, animations: "subtle" },
    );
    const { watchers, shown, marked, document } = page({ html });

    // The page's first section follows the theme too, and shows at once: a Hero's heading and
    // picture never fade in.
    expect(document.getElementById("top")?.getAttribute("data-wf-entrance")).toBe("fade");
    expect(marked()).toBe(true);
    expect(shown()).toEqual(["top"]);
    // Only the others that move wait: the one set to None isn't watched.
    expect([...(watchers[0]?.observed ?? [])].map((each) => each.id)).toEqual(["bottom"]);
  });
});
