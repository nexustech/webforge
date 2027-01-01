import type { NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "../catalogue/index.js";
import { openWindow, runBehaviour, testPicture } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { renderNodesToHtml } from "../render-static.js";

// The "strip" behaviour (#2093, #1573) on Logos and Scrolling text as the export renders them. How
// it looks and moves in a browser is e2e/export/moving-strip.spec.ts's.

const logo = (width: number, index: number): NodeDoc => ({
  type: "Logo",
  props: {
    id: `logo-${index}`,
    name: `Logo ${width}`,
    image: { mediaId: "logo" },
    link: { kind: "url", href: `https://example.com/${index}` },
  },
});

/** A Logos section in a strip, a logo for each width. */
const logos = (widths: readonly number[], props: Record<string, unknown> = {}): NodeDoc => ({
  type: "Logos",
  props: { id: "logos", variant: "strip", items: widths.map(logo), ...props },
});

/** Scrolling text of `count` phrases. */
const phrases = (count: number, props: Record<string, unknown> = {}): NodeDoc => ({
  type: "ScrollingText",
  props: {
    id: "text",
    phrases: Array.from({ length: count }, (_, index) => ({ id: `${index}`, text: `P${index}` })),
    ...props,
  },
});

/** What a page is laid out as: everything a browser would say of its sizes and its directions. */
type Laid = {
  /** The strip's window's width. */
  room: number;
  /** Each item's width, in turn. */
  widths: readonly number[];
  /** The direction its window is laid out in. */
  direction: "ltr" | "rtl";
  /** The space inside an item that grows as the space between them does: a phrase's to its symbol. */
  inside: boolean;
};

const GAP = 48;

/** A page of `node` with `strip.js` run on it, laid out as `given` says. */
function page(node: NodeDoc, given: Partial<Laid> = {}, { language = "en-GB", less = false } = {}) {
  const laid: Laid = { room: 400, widths: [100], direction: "ltr", inside: false, ...given };
  const window = openWindow({ width: 1024, height: 768 }) as unknown as typeof globalThis;
  const { document } = window;
  document.body.innerHTML = renderNodesToHtml([node], siteLibrary, {
    ...EDITOR_RENDER_CONTEXT,
    href: (link) => (link.kind === "url" ? link.href : "#"),
    language,
    image: () => testPicture(100, 48, { alt: "" }),
  });
  const found = <E extends HTMLElement = HTMLElement>(selector: string) => {
    const element = document.querySelector<E>(selector);
    if (element === null) throw new Error(`No ${selector}`);
    return element;
  };
  const root = found("[data-wf-strip]");
  const view = found("[data-wf-strip-window]");
  const track = view.firstElementChild as HTMLElement;
  const set = track.firstElementChild as HTMLElement;
  // As Advanced options and a site's own code may give them.
  set.id = "the-set";
  for (const [index, each] of [...set.querySelectorAll("*")].entries()) each.id = `the-${index}`;

  const gap = () => Number.parseFloat(root.style.getPropertyValue("--wf-strip-gap")) || GAP;
  const itemWidth = (index: number) =>
    (laid.widths[index % laid.widths.length] ?? 0) + (laid.inside ? gap() - GAP : 0);
  const setWidth = () =>
    [...set.children].reduce((sum, _, index) => sum + itemWidth(index) + gap(), 0);
  const getComputedStyle = (element: Element) => {
    const width =
      element === view
        ? laid.room
        : element === set
          ? setWidth()
          : itemWidth([...set.children].indexOf(element));
    return { width: `${width}px`, direction: laid.direction, columnGap: `${gap()}px` };
  };

  /** Each animation it made, newest last. */
  const moves: {
    frames: { transform: string }[];
    duration: number;
    currentTime: number;
    running: boolean;
    cancelled: boolean;
  }[] = [];
  track.animate = ((frames: { transform: string }[], options: { duration: number }) => {
    const move = {
      frames: [...frames],
      duration: options.duration,
      currentTime: 0,
      running: true,
      cancelled: false,
      play: () => {
        move.running = true;
      },
      pause: () => {
        move.running = false;
      },
      cancel: () => {
        move.cancelled = true;
      },
    };
    moves.push(move);
    return move;
  }) as unknown as typeof track.animate;

  let changed = () => {};
  const media = {
    matches: less,
    addEventListener: (_: string, listener: () => void) => {
      changed = listener;
    },
  };
  Object.defineProperty(window, "matchMedia", { value: () => media, configurable: true });
  let sized = () => {};
  const watched = new Set<Element>();
  let seen: (entries: { isIntersecting: boolean }[]) => void = () => {};
  runBehaviour("strip", window, {
    getComputedStyle,
    ResizeObserver: class {
      constructor(callback: () => void) {
        sized = callback;
      }
      observe(element: Element) {
        watched.add(element);
      }
    },
    IntersectionObserver: class {
      constructor(callback: typeof seen) {
        seen = callback;
      }
      observe() {}
    },
  });
  const copies = () => root.querySelector<HTMLElement>("[data-wf-strip-copies]");
  const button = found<HTMLButtonElement>("[data-wf-strip-play]");
  return {
    document,
    laid,
    root,
    view,
    set,
    button,
    moves,
    copies,
    /** The link of the logo `index` along, once. */
    link: (index = 0) => found<HTMLAnchorElement>(`[href="https://example.com/${index}"]`),
    copied: () => copies()?.children.length ?? 0,
    gap,
    setWidth,
    move: () => {
      const last = moves.at(-1);
      if (last === undefined || last.cancelled) throw new Error("It doesn't move");
      return last;
    },
    /** Says it's near the screen, or not. */
    near: (isIntersecting = true) => seen([{ isIntersecting }]),
    /** Says that `element`'s size changed, if the script watches it. */
    resized: (element: Element = view) => {
      if (watched.has(element)) sized();
    },
    lessMotion: (matches: boolean) => {
      media.matches = matches;
      changed();
    },
    pointer: (type: "pointerenter" | "pointerleave", pointerType = "mouse") => {
      const event = new window.Event(type);
      Object.defineProperty(event, "pointerType", { value: pointerType });
      view.dispatchEvent(event);
    },
    /** Puts the keyboard's focus on `link`, or a click's. */
    focus: (link: Element, keyboard = true) => {
      Object.defineProperty(link, "matches", { value: () => keyboard, configurable: true });
      link.dispatchEvent(new window.Event("focusin", { bubbles: true }));
    },
    blur: () => view.dispatchEvent(new window.Event("focusout", { bubbles: true })),
  };
}

/** Which way it goes, in px a round, from its first frame to its last. */
const goes = (frames: readonly { transform: string }[]) => {
  const at = (index: number) =>
    Number(/translateX\((-?[\d.]+)px\)/.exec(frames[index]?.transform ?? "")?.[1] ?? 0);
  return at(1) - at(0);
};

describe("the copies", () => {
  it("are of the first things in it, only as many as cover the strip once", () => {
    // Each takes 148 px of 400: three do.
    const { copies, copied, setWidth, move } = page(logos([100, 100, 100, 100, 100]));
    expect(copied()).toBe(3);
    expect([...(copies()?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual(
      ["https://example.com/0", "https://example.com/1", "https://example.com/2"],
    );
    expect(goes(move().frames)).toBe(-setWidth());
  });

  it("go round again where one set doesn't cover it", () => {
    const { copied } = page(logos([100, 100]), { room: 1000 });
    expect(copied()).toBe(7);
  });

  it("are 40 at most: past that everything stands further apart, until they cover it", () => {
    for (const inside of [false, true]) {
      const { copied, gap, laid } = page(phrases(1), { room: 3840, widths: [20], inside });
      expect(copied()).toBe(40);
      const each = 20 + gap() + (inside ? gap() - GAP : 0);
      expect(each * 40).toBeCloseTo(laid.room, 5);
    }
  });

  it("are for the eye alone, with no id of their own", () => {
    const { copies, document } = page(logos([100, 100, 100, 100]));
    expect(copies()?.getAttribute("aria-hidden")).toBe("true");
    const links = [...(copies()?.querySelectorAll("a") ?? [])];
    expect(links).toHaveLength(3);
    for (const link of links) expect(link.getAttribute("tabindex")).toBe("-1");
    expect(document.querySelectorAll("#the-set, #the-0, #the-1")).toHaveLength(3);
    expect([copies()?.hasAttribute("id"), copies()?.querySelector("[id]")]).toEqual([false, null]);
  });

  it("aren't made for one logo, which stands still, and are for one phrase", () => {
    const one = page(logos([100]));
    expect([one.moves, one.copies()]).toEqual([[], null]);
    expect(one.root.hasAttribute("data-still")).toBe(true);
    expect(one.root.hasAttribute("data-ready")).toBe(false);
    expect(page(phrases(1)).copied()).toBe(3);
  });
});

describe("the way it goes", () => {
  const LEFT = -1;
  const RIGHT = 1;
  // The site's language, the direction it's laid out in, and the way Forwards goes.
  for (const [language, direction, forwards] of [
    ["en-GB", "ltr", LEFT],
    ["ar", "ltr", RIGHT],
    ["en", "rtl", RIGHT],
    ["ar", "rtl", RIGHT],
  ] as const) {
    it(`is the way the site's language or its own code says, for logos: "${language}", ${direction}`, () => {
      const way = (direction_: string) => {
        const { move } = page(
          logos([100, 100], { direction: direction_ }),
          { direction },
          { language },
        );
        return Math.sign(goes(move().frames));
      };
      expect(way("forwards")).toBe(forwards);
      expect(way("backwards")).toBe(-forwards);
    });
  }

  it("is the way its own words are read, for text, whatever the site's language", () => {
    const way = (language: string, direction: "ltr" | "rtl") =>
      Math.sign(goes(page(phrases(2), { direction }, { language }).move().frames));
    expect(way("ar", "ltr")).toBe(LEFT);
    expect(way("en", "rtl")).toBe(RIGHT);
  });

  it("takes the time its speed says for a set, whatever its length", () => {
    const time = (speed: string, widths: number[]) =>
      page(logos(widths, { speed }), { widths }).move().duration;
    expect(time("slow", [152, 152])).toBe(10_000);
    expect(time("medium", [152, 152])).toBe(5000);
    expect(time("slow", [152, 152, 152, 152])).toBe(20_000);
  });
});

describe("stopping it", () => {
  it("is what its button does, which says what it would do next", () => {
    const { button, root, move, near } = page(phrases(2));
    near();
    expect(move().running).toBe(true);
    expect(button.getAttribute("aria-label")).toBe("Stop the movement");
    expect(root.hasAttribute("data-playing")).toBe(true);
    button.click();
    expect(move().running).toBe(false);
    expect(button.getAttribute("aria-label")).toBe("Start the movement");
    expect(root.hasAttribute("data-playing")).toBe(false);
    button.click();
    expect(move().running).toBe(true);
  });

  it("is what the mouse over it does, and a finger doesn't", () => {
    const { move, near, pointer } = page(phrases(2));
    near();
    pointer("pointerenter", "touch");
    expect(move().running).toBe(true);
    pointer("pointerenter");
    expect(move().running).toBe(false);
    pointer("pointerleave");
    expect(move().running).toBe(true);
  });

  it("is what the keyboard's focus on a logo does, and a click's or a copy's doesn't", () => {
    const { move, near, link, copies, focus, blur } = page(logos([100, 100, 100]));
    near();
    const copy = copies()?.querySelector("a");
    if (!copy) throw new Error("No copy");
    focus(link(), false);
    expect(move().running).toBe(true);
    focus(copy);
    expect(move().running).toBe(true);
    focus(link());
    expect(move().running).toBe(false);
    blur();
    expect(move().running).toBe(true);
  });

  it("happens out of view, until it's near again", () => {
    const { move, near } = page(phrases(2));
    expect(move().running).toBe(false);
    near();
    expect(move().running).toBe(true);
    near(false);
    expect(move().running).toBe(false);
  });

  it("lasts until each reason for it has gone", () => {
    const { move, near, link, focus, blur, pointer, button } = page(logos([100, 100, 100]));
    near();
    focus(link());
    pointer("pointerenter");
    blur();
    expect(move().running).toBe(false);
    focus(link());
    pointer("pointerleave");
    expect(move().running).toBe(false);
    button.click();
    blur();
    expect(move().running).toBe(false);
  });

  it("ends when it's started from its button, whatever else held it, but not out of view", () => {
    for (const held of ["mouse", "focus"] as const) {
      const { move, near, link, focus, pointer, button } = page(logos([100, 100, 100]));
      near();
      button.click();
      if (held === "mouse") pointer("pointerenter");
      else focus(link());
      button.click();
      expect(move().running, held).toBe(true);
      near(false);
      expect(move().running, held).toBe(false);
    }
  });
});

describe("bringing the logo the keyboard is on into view", () => {
  const box = (left: number, width: number) => () => ({ left, right: left + width }) as DOMRect;

  for (const [name, direction, way] of [
    ["to the left", "forwards", -1],
    ["to the right", "backwards", 1],
  ] as const) {
    it(`moves the strip that goes ${name} until it's in the middle`, () => {
      const { view, link, move, focus, setWidth } = page(
        logos([100, 100, 100, 100, 100, 100], { direction }),
      );
      view.getBoundingClientRect = box(0, 400);
      const shift = () => {
        const part = move().currentTime / move().duration;
        return way === -1 ? -part * setWidth() : (part - 1) * setWidth();
      };
      // Its middle is 700 px along: off the far edge.
      move().currentTime = way === -1 ? 0 : move().duration * 0.99999;
      link(3).getBoundingClientRect = () => box(650 + shift(), 100)();
      focus(link(3));
      expect(650 + shift() + 50).toBeCloseTo(200, 0);
    });
  }

  it("leaves one that shows whole, with room for its ring", () => {
    const { view, link, move, focus } = page(logos([100, 100, 100, 100]));
    view.getBoundingClientRect = box(0, 400);
    move().currentTime = 1000;
    link().getBoundingClientRect = box(8, 100);
    focus(link());
    expect(move().currentTime).toBe(1000);
    link().getBoundingClientRect = box(7, 100);
    focus(link());
    expect(move().currentTime).not.toBe(1000);
  });
});

describe("measuring it again", () => {
  it("adds the copies a wider strip needs, and goes on from where it was", () => {
    const { laid, resized, copied, move, moves, button, near } = page(logos([100, 100]));
    near();
    button.click();
    move().currentTime = move().duration / 4;
    resized();
    expect(moves).toHaveLength(1);
    laid.room = 1000;
    resized();
    expect(moves[0]?.cancelled).toBe(true);
    expect(copied()).toBe(7);
    expect(move().currentTime / move().duration).toBeCloseTo(0.25, 5);
    expect(move().running).toBe(false);
  });

  it("leaves it alone while the copies there are cover it", () => {
    // Three copies cover 444 px.
    const { laid, resized, moves } = page(phrases(2));
    for (const room of [200, 440]) {
      laid.room = room;
      resized();
    }
    expect(moves).toHaveLength(1);
    laid.room = 450;
    resized();
    expect(moves).toHaveLength(2);
  });

  it("puts the space back in a narrower strip that had stretched it", () => {
    const { laid, resized, gap, moves } = page(phrases(1), { room: 3840, widths: [20] });
    resized();
    expect(moves).toHaveLength(1);
    expect(gap()).toBeGreaterThan(GAP);
    laid.room = 400;
    resized();
    expect(gap()).toBe(GAP);
  });

  it("stops where it's hidden, and starts when it's back", () => {
    const { laid, resized, moves } = page(phrases(2));
    for (const room of [0, 400]) {
      laid.room = room;
      resized();
    }
    expect(moves.map(({ cancelled }) => cancelled)).toEqual([true, false]);
  });

  it("follows what's in it, such as a font that loads late", () => {
    const { laid, resized, set, move, setWidth } = page(phrases(3));
    laid.widths = [140];
    resized(set);
    expect(goes(move().frames)).toBe(-setWidth());
  });

  it("waits for a width, where it's hidden on this screen size", () => {
    const { laid, resized, moves, copied } = page(phrases(2), { room: 0 });
    expect(moves).toHaveLength(0);
    laid.room = 400;
    resized();
    expect(moves).toHaveLength(1);
    expect(copied()).toBe(3);
  });
});

describe("less motion", () => {
  it("leaves it standing, with no button, no copies and no movement", () => {
    const { root, moves, copies, resized } = page(phrases(2), {}, { less: true });
    resized();
    expect([root.hasAttribute("data-ready"), moves, copies()]).toEqual([false, [], null]);
  });

  it("asked for during the visit, puts it back; and back again", () => {
    const { root, moves, copies, lessMotion, gap } = page(phrases(1), {
      room: 3840,
      widths: [20],
    });
    expect(root.hasAttribute("data-ready")).toBe(true);
    lessMotion(true);
    expect([root.hasAttribute("data-ready"), moves[0]?.cancelled, copies()]).toEqual([
      false,
      true,
      null,
    ]);
    expect(gap()).toBe(GAP);
    lessMotion(false);
    expect(root.hasAttribute("data-ready")).toBe(true);
    expect(moves).toHaveLength(2);
  });
});

it("loads its pictures, the copies' too, once it's near and not before", () => {
  const { root, near } = page(logos([100, 100]));
  const loading = () => [
    ...new Set([...root.querySelectorAll("img")].map((image) => image.getAttribute("loading"))),
  ];
  expect(loading()).toEqual(["lazy"]);
  near();
  expect(loading()).toEqual(["eager"]);
});
