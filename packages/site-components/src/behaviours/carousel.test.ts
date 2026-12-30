import type { NodeDoc } from "@webforge/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { siteLibrary } from "../catalogue/index.js";
import { openWindow, runBehaviour } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { renderNodesToHtml } from "../render-static.js";

// The "carousel" behaviour (2.10) on a Carousel as the export renders it.

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const slide = (n: number): NodeDoc => ({
  type: "CarouselSlide",
  props: { id: `slide-${n}`, text: `Slide ${n}`, name: "" },
});

/** A page of its own with a Carousel of `count` slides, and `carousel.js` run on it after `before`. */
function page(
  props: Record<string, unknown> = {},
  count = 3,
  reducedMotion = false,
  before: (track: HTMLElement) => void = () => {},
) {
  const happy = openWindow({ width: 1024, height: 768 });
  const window = happy as unknown as typeof globalThis;
  const { document } = window;
  document.body.innerHTML = renderNodesToHtml(
    [
      {
        type: "Carousel",
        props: {
          id: "carousel",
          label: "Testimonials",
          slides: Array.from({ length: count }, (_, index) => slide(index + 1)),
          ...props,
        },
      },
    ],
    siteLibrary,
    EDITOR_RENDER_CONTEXT,
  );
  Object.defineProperty(window, "matchMedia", {
    value: (query: string) => ({ matches: reducedMotion && query.includes("reduce") }),
    configurable: true,
  });
  const track = document.querySelector<HTMLElement>("[data-wf-carousel-track]");
  if (track === null) throw new Error("No track");
  const scrolled = vi.fn();
  track.scrollTo = scrolled as typeof track.scrollTo;
  before(track);
  let resized = () => {};
  const watched: Element[] = [];
  runBehaviour("carousel", window, {
    setInterval,
    clearInterval,
    ResizeObserver: class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe(element: Element) {
        watched.push(element);
      }
    },
  });
  const root = document.querySelector<HTMLElement>("[data-wf-carousel]");
  if (root === null) throw new Error("No carousel");
  const button = (name: string) => {
    const found = root.querySelector<HTMLButtonElement>(`[data-wf-carousel-${name}]`);
    if (found === null) throw new Error(`No ${name} button`);
    return found;
  };
  const status = () => root.querySelector("[data-wf-carousel-status]");
  const resize = () => resized();
  return { document, window, root, track, button, status, scrolled, watched, resize };
}

/**
 * Lays the strip's slides out `step` px apart (16 px of it a gap) in a strip `width` px wide. A
 * negative `step` lays them out from right to left.
 */
const layOut = (track: HTMLElement, step: number, width: number) => {
  const slides = [...track.children];
  slides.forEach((slide, index) => {
    Object.defineProperty(slide, "offsetLeft", { value: index * step, configurable: true });
    Object.defineProperty(slide, "offsetWidth", {
      value: Math.abs(step) - 16,
      configurable: true,
    });
  });
  Object.defineProperty(track, "clientWidth", { value: width, configurable: true });
  Object.defineProperty(track, "scrollWidth", {
    value: slides.length * Math.abs(step) - 16,
    configurable: true,
  });
};

/** The dots of a Carousel, their names, and the name of the one marked as in view. */
const dotsOf = (root: HTMLElement) => {
  const all = () => [...root.querySelectorAll<HTMLButtonElement>("[data-wf-carousel-dots] button")];
  return {
    all,
    names: () => all().map((dot) => dot.getAttribute("aria-label")),
    marked: () =>
      all()
        .filter((dot) => dot.getAttribute("aria-current") === "true")
        .map((dot) => dot.getAttribute("aria-label")),
  };
};

describe("the carousel behaviour (2.10)", () => {
  it("names each slide for screen readers and shows its buttons", () => {
    const { root, document } = page();

    const slides = [...document.querySelectorAll(".site-carousel-slide")];
    expect(slides.map((each) => each.getAttribute("aria-label"))).toEqual([
      "1 of 3",
      "2 of 3",
      "3 of 3",
    ]);
    expect(slides[0]?.getAttribute("role")).toBe("group");
    expect(slides[0]?.getAttribute("aria-roledescription")).toBe("slide");
    // On an element that may take the role, not the figure inside it (#1156).
    expect(slides.map((each) => each.tagName)).toEqual(["DIV", "DIV", "DIV"]);
    expect(document.querySelector("figure[role]")).toBeNull();
    expect(root.querySelector<HTMLElement>("[data-wf-carousel-controls]")?.hidden).toBe(false);
  });

  it("makes a strip whose one slide is wider than it a stop for Tab, as it scrolls (#1667)", () => {
    const { track, root, resize, watched } = page({}, 1, false, (strip) => layOut(strip, 616, 400));
    expect(watched).toEqual([track, ...track.children]);
    expect(track.tabIndex).toBe(0);
    expect(root.querySelector<HTMLElement>("[data-wf-carousel-controls]")?.hidden).toBe(true);
    // The window made wider: it all shows, so there's nothing to scroll.
    layOut(track, 616, 800);
    resize();
    expect(track.tabIndex).toBe(-1);
    layOut(track, 616, 400);
    resize();
    expect(track.tabIndex).toBe(0);
  });

  it("keeps the buttons hidden for one slide: there's nowhere to go", () => {
    const { root, track } = page({}, 1);

    expect(root.querySelector<HTMLElement>("[data-wf-carousel-controls]")?.hidden).toBe(true);
    // Nor is the strip a stop for Tab.
    expect(track.tabIndex).toBe(-1);
  });

  it("goes to the next and previous slide, round past either end, and says which shows", () => {
    const { root, button, status } = page();

    button("next").click();
    expect(root.dataset.current).toBe("1");
    expect(status()?.textContent).toBe("2 of 3");
    button("next").click();
    button("next").click();
    expect(root.dataset.current).toBe("0");
    button("previous").click();
    expect(root.dataset.current).toBe("2");
    expect(status()?.textContent).toBe("3 of 3");
  });

  it("leaves how it scrolls to the strip's CSS: smooth, or at once under reduced motion", () => {
    const { button, scrolled, track } = page({}, 3, true);

    button("next").click();
    // No `behavior`, which would override the CSS's `motion-reduce:scroll-auto`.
    expect(scrolled).toHaveBeenLastCalledWith({ left: 0 });
    expect(track.className).toContain("scroll-smooth");
    expect(track.className).toContain("motion-reduce:scroll-auto");
  });

  it("moves logos a page of what's in view at a time, the last page full", () => {
    const { root, track, button, status, scrolled } = page({ variant: "logos" }, 10);
    // Four in view, in a strip 984 px long, which scrolls 600 px at most: slide 7 is the last a page
    // can start at.
    layOut(track, 100, 384);

    button("next").click();
    expect(root.dataset.current).toBe("4");
    expect(status()?.textContent).toBe("5 to 8 of 10");
    // Not slides 9 and 10 alone with empty space: the last four.
    button("next").click();
    expect(root.dataset.current).toBe("6");
    expect(status()?.textContent).toBe("7 to 10 of 10");
    expect(scrolled).toHaveBeenLastCalledWith(expect.objectContaining({ left: 600 }));
    button("next").click();
    expect(root.dataset.current).toBe("0");
    // Round the other way too: to the last full page, not slide 10 alone.
    button("previous").click();
    expect(root.dataset.current).toBe("6");
    expect(status()?.textContent).toBe("7 to 10 of 10");
    button("previous").click();
    expect(root.dataset.current).toBe("2");
    expect(status()?.textContent).toBe("3 to 6 of 10");
  });

  it("moves with the arrow keys while the focus is in it, not with a modifier held", () => {
    const { root, window, track } = page();
    const press = (key: string, init: KeyboardEventInit = {}) => {
      const event = new window.KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      track.dispatchEvent(event);
      return event.defaultPrevented;
    };

    expect(press("ArrowRight")).toBe(true);
    expect(root.dataset.current).toBe("1");
    expect(press("ArrowLeft")).toBe(true);
    expect(root.dataset.current).toBe("0");
    // Alt+Left is the browser's Back; Shift+Arrow selects text.
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
      expect(press("ArrowRight", { [modifier]: true }), modifier).toBe(false);
    }
    expect(root.dataset.current).toBe("0");
  });

  it("moves the way the arrow keys point where text runs from right to left (#2984)", () => {
    const { root, window, track } = page();
    track.style.direction = "rtl";
    const press = (key: string) =>
      track.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));

    // The next slide is on the left.
    press("ArrowLeft");
    expect(root.dataset.current).toBe("1");
    press("ArrowRight");
    expect(root.dataset.current).toBe("0");
  });

  it("follows a swipe once the strip comes to rest", () => {
    const { root, track, document, window } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });
    const scrollTo = (left: number) => {
      track.scrollLeft = left;
      track.dispatchEvent(new window.Event("scroll"));
    };

    scrollTo(40);
    scrollTo(90);
    expect(root.dataset.current).toBeUndefined();
    vi.advanceTimersByTime(150);
    expect(root.dataset.current).toBe("1");
  });

  it("counts a quick run of presses as they add up, whatever the strip passes meanwhile (#330)", () => {
    const { root, track, document, window, button, status } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });
    const scrollTo = (left: number) => {
      track.scrollLeft = left;
      track.dispatchEvent(new window.Event("scroll"));
    };

    button("next").click();
    scrollTo(30);
    button("previous").click();
    // Next's smooth scroll carries on past slide 2 for a moment (Firefox), then turns back.
    scrollTo(10);
    scrollTo(100);
    button("previous").click();

    expect(root.dataset.current).toBe("2");
    expect(status()?.textContent).toBe("3 of 3");
    scrollTo(200);
    vi.advanceTimersByTime(150);
    expect(root.dataset.current).toBe("2");
  });

  it("takes no pause on the way to where a press sends it for a rest (WebKit, #334)", () => {
    const { root, track, document, window, button, status } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });
    const scrollTo = (left: number) => {
      track.scrollLeft = left;
      track.dispatchEvent(new window.Event("scroll"));
    };

    // WebKit's smooth scroll: an event just after it starts, then none for over a second.
    button("next").click();
    scrollTo(3);
    vi.advanceTimersByTime(1_000);
    expect(root.dataset.current).toBe("1");
    scrollTo(100);
    vi.advanceTimersByTime(150);
    button("previous").click();
    scrollTo(50);
    vi.advanceTimersByTime(1_000);
    button("previous").click();

    expect(root.dataset.current).toBe("2");
    expect(status()?.textContent).toBe("3 of 3");
  });

  it("keeps where a press sends it when the strip itself takes the focus on the way (WebKit, #1695)", () => {
    const { root, track, document, window, button, status } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });
    const scrollTo = (left: number) => {
      track.scrollLeft = left;
      track.dispatchEvent(new window.Event("scroll"));
    };

    // Back past the first slide to the last, then the strip focused while it's on its way: focus
    // on the strip itself scrolls nothing, so it isn't a scroll by hand.
    button("previous").click();
    expect(status()?.textContent).toBe("3 of 3");
    scrollTo(100);
    track.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
    // WebKit's smooth scroll: no event for over a second, half way there.
    vi.advanceTimersByTime(1_000);
    expect(root.dataset.current).toBe("2");

    track.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(root.dataset.current).toBe("0");
    expect(status()?.textContent).toBe("1 of 3");
  });

  it("follows a link in a slide that takes the focus, which scrolls the strip to it", () => {
    const { root, track, document, window, button } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });

    button("next").click();
    // The focus moves to something inside the strip, which the browser scrolls into view.
    slides[2]?.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
    track.scrollLeft = 200;
    track.dispatchEvent(new window.Event("scroll"));
    vi.advanceTimersByTime(150);

    expect(root.dataset.current).toBe("2");
  });

  it.each([
    ["a swipe", "pointerdown"],
    ["a touch", "touchstart"],
    ["the wheel", "wheel"],
  ])("follows %s that takes over from a press's scroll", (_name, type) => {
    const { root, track, document, window, button } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });

    button("next").click();
    track.dispatchEvent(new window.Event(type));
    track.scrollLeft = 190;
    track.dispatchEvent(new window.Event("scroll"));
    vi.advanceTimersByTime(150);

    expect(root.dataset.current).toBe("2");
  });

  it("follows a scroll after a press that had nowhere to scroll", () => {
    const { root, track, document, window, button } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });

    // The strip is at slide 2 already (its scroll events not yet fired): nothing to wait for.
    track.scrollLeft = 100;
    button("next").click();
    // Then it's scrolled on without a pointer (momentum, the scroll bar's arrows).
    track.scrollLeft = 190;
    track.dispatchEvent(new window.Event("scroll"));
    vi.advanceTimersByTime(150);

    expect(root.dataset.current).toBe("2");
  });

  it("puts the strip back at the current slide if a press's scroll stops short, then counts its rests", () => {
    const { root, track, document, window, button, scrolled } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });
    const scrollTo = (left: number) => {
      track.scrollLeft = left;
      track.dispatchEvent(new window.Event("scroll"));
    };

    // Next's scroll stops at 30 px (WebKit dropping a smooth scroll, or a resize): never arrives.
    button("next").click();
    scrollTo(30);
    vi.advanceTimersByTime(2_000);
    expect(root.dataset.current).toBe("1");
    scrolled.mockClear();
    vi.advanceTimersByTime(1_000);
    expect(scrolled).toHaveBeenCalledWith({ left: 100 });
    // From then on, where the strip rests counts again.
    scrollTo(190);
    vi.advanceTimersByTime(150);

    expect(root.dataset.current).toBe("2");
  });

  it("leaves a strip that arrived where it is", () => {
    const { track, document, window, button, scrolled } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });

    button("next").click();
    track.scrollLeft = 100;
    track.dispatchEvent(new window.Event("scroll"));
    scrolled.mockClear();
    vi.advanceTimersByTime(5_000);

    expect(scrolled).not.toHaveBeenCalled();
  });

  it("lets a press decide, not a scroll before it that hadn't yet come to rest (#330)", () => {
    const { root, track, document, window, button } = page({}, 3);
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
    });

    button("next").click();
    track.scrollLeft = 100;
    track.dispatchEvent(new window.Event("scroll"));
    // Pressed before that scroll counted as at rest, with the strip still at slide 2.
    vi.advanceTimersByTime(100);
    button("previous").click();
    vi.advanceTimersByTime(100);
    expect(root.dataset.current).toBe("0");
    button("previous").click();
    expect(root.dataset.current).toBe("2");
  });

  describe("the strip's end (#1646)", () => {
    it("shows the last slide whole where those in view are a little wider than the strip", () => {
      const { root, track, window, button, status, scrolled } = page({ variant: "logos" }, 10);
      // A quarter of 1,152 px each, and a 16 px gap on top.
      layOut(track, 304, 1_152);

      button("previous").click();
      expect(status()?.textContent).toBe("7 to 10 of 10");
      // Not slide 7's own place (1,824), which cuts 48 px off slide 10.
      expect(scrolled).toHaveBeenLastCalledWith({ left: 1_872 });

      // Swiped to the end, it's at that last page, so the next press of Previous leaves it.
      track.dispatchEvent(new window.Event("pointerdown"));
      track.scrollLeft = 1_872;
      track.dispatchEvent(new window.Event("scroll"));
      vi.advanceTimersByTime(150);
      expect(root.dataset.current).toBe("6");
      button("previous").click();
      expect(root.dataset.current).toBe("2");
    });

    it("moves by one slide when asked, with several in view and the next peeking in", () => {
      const { root, button, status, scrolled } = page({ variant: "logos" }, 20, false, (track) => {
        track.closest("[data-wf-carousel]")?.setAttribute("data-wf-carousel-step", "item");
        layOut(track, 269, 1_152);
      });

      button("next").click();
      expect(root.dataset.current).toBe("1");
      expect(status()?.textContent).toBe("2 to 5 of 20");
      button("previous").click();
      button("previous").click();
      // Every picture can be reached: the last four, at the strip's end.
      expect(status()?.textContent).toBe("17 to 20 of 20");
      expect(scrolled).toHaveBeenLastCalledWith({ left: 4_212 });
    });

    it.each([
      ["four on a computer", 4, 292, 1_152],
      ["four, their widths rounded up", 4, 292, 1_151],
      ["two on a phone", 2, 179.5, 343],
      ["two, their widths rounded up", 2, 179.5, 342],
    ])("keeps logos that all fit still: %s", (_, count, step, width) => {
      const { button, status, scrolled } = page(
        { variant: "logos", autoplay: true, interval: "5" },
        count,
        false,
        (strip) => layOut(strip, step, width),
      );

      vi.advanceTimersByTime(15_000);
      button("next").click();
      button("previous").click();
      for (const [to] of scrolled.mock.calls) expect(to).toEqual({ left: 0 });
      expect(status()?.textContent).toBe(`1 to ${count} of ${count}`);
    });

    it("plays logos a page at a time, each at a logo's own place", () => {
      const { track, scrolled } = page(
        { variant: "logos", autoplay: true, interval: "5" },
        10,
        false,
        (strip) => layOut(strip, 292, 1_152),
      );
      scrolled.mockImplementation(({ left }: { left: number }) => {
        track.scrollLeft = left;
      });

      vi.advanceTimersByTime(15_000);
      // Logos 5, 7 and back to 1.
      expect(scrolled.mock.calls).toEqual([[{ left: 1_168 }], [{ left: 1_752 }], [{ left: 0 }]]);
    });

    it("goes the other way where text runs from right to left", () => {
      const { root, track, window, button, status, scrolled } = page(
        { variant: "logos" },
        10,
        false,
        (strip) => layOut(strip, -292, 1_152),
      );

      button("next").click();
      expect(status()?.textContent).toBe("5 to 8 of 10");
      expect(scrolled).toHaveBeenLastCalledWith({ left: -1_168 });
      button("next").click();
      expect(status()?.textContent).toBe("7 to 10 of 10");
      expect(scrolled).toHaveBeenLastCalledWith({ left: -1_752 });

      track.dispatchEvent(new window.Event("pointerdown"));
      track.scrollLeft = -584;
      track.dispatchEvent(new window.Event("scroll"));
      vi.advanceTimersByTime(150);
      expect(root.dataset.current).toBe("2");
    });

    it("reaches the end of a strip that scrolls by less than a slide", () => {
      const { track, button, status, scrolled } = page({}, 2);
      // Two slides that each take 60% of the strip: slide 2 can't start it, but can be shown whole.
      layOut(track, 616, 1_000);

      button("next").click();
      expect(status()?.textContent).toBe("2 of 2");
      expect(scrolled).toHaveBeenLastCalledWith({ left: 216 });
    });
  });

  it("brings in the slide the keyboard goes to, whole, not the one that's pressed (#1667)", () => {
    const { track, window } = page({}, 4);
    const second = track.children[1];
    if (second === undefined) throw new Error("Too few slides");
    second.innerHTML = '<a href="#shop">Shop</a>';
    const link = second.querySelector("a");
    const scrolledBy = vi.fn();
    track.scrollBy = scrolledBy;
    const between = (element: Element, left: number, right: number) =>
      vi
        .spyOn(element, "getBoundingClientRect")
        .mockReturnValue(new window.DOMRect(left, 0, right - left, 100));
    between(track, 100, 500);
    between(second, 450, 650);
    const focus = (byKeyboard: boolean) => {
      if (link === null) throw new Error("No link");
      vi.spyOn(link, "matches").mockReturnValue(byKeyboard);
      link.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
    };

    focus(false);
    expect(scrolledBy).not.toHaveBeenCalled();
    // Past the strip's end, then its start, whole in view, and wider than the strip.
    for (const [left, right] of [
      [450, 650],
      [-50, 150],
      [200, 400],
      [50, 650],
    ] as const) {
      between(second, left, right);
      focus(true);
    }
    expect(scrolledBy.mock.calls).toEqual([[{ left: 150 }], [{ left: -150 }]]);
  });

  describe("slides that all fit (#1667)", () => {
    /** Four logos 200 px apart, in a strip 784 px wide, which they just fill, or `width`. */
    const logos = (width = 784, props: Record<string, unknown> = {}, reducedMotion = false) =>
      page({ variant: "logos", dots: "under", ...props }, 4, reducedMotion, (track) =>
        layOut(track, 200, width),
      );
    const dotsBox = (root: HTMLElement) =>
      root.querySelector<HTMLElement>("[data-wf-carousel-dots]");

    it("hides its buttons and dots, and takes no Tab stop or arrow key", () => {
      const { root, track, button, scrolled, window } = logos();
      expect(button("next").parentElement?.hidden).toBe(true);
      expect(dotsBox(root)?.hidden).toBe(true);
      expect(track.tabIndex).toBe(-1);
      const key = new window.KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      });
      track.dispatchEvent(key);
      expect(key.defaultPrevented).toBe(false);
      expect(scrolled).not.toHaveBeenCalled();
    });

    it("shows them again once the slides no longer fit, and hides them once they do", () => {
      const { root, track, button, resize } = logos();
      layOut(track, 200, 384);
      resize();
      expect(button("next").parentElement?.hidden).toBe(false);
      expect(dotsBox(root)?.hidden).toBe(false);
      expect(track.tabIndex).toBe(0);
      layOut(track, 200, 784);
      resize();
      expect(button("next").parentElement?.hidden).toBe(true);
      expect(track.tabIndex).toBe(-1);
    });

    it("says no slide is current when a picture that arrives late only makes the strip longer", () => {
      const { root, track, resize } = logos(384);
      layOut(track, 220, 384);
      resize();
      expect(root.dataset.current).toBeUndefined();
    });

    it("watches each slide's size, as a picture that arrives widens its slide, not the strip", () => {
      const { track, watched } = logos();
      expect(watched).toEqual([track, ...track.children]);
    });

    it("moves the focus to the strip when the button it's on goes", () => {
      const { document, track, button, resize } = logos(384);
      button("next").focus();
      layOut(track, 200, 784);
      resize();
      expect(document.activeElement).toBe(track);
    });

    it("waits for a strip in a closed tab to have a width: its buttons show", () => {
      const { button, track, resize } = logos(0);
      expect(button("next").parentElement?.hidden).toBe(false);
      layOut(track, 200, 784);
      resize();
      expect(button("next").parentElement?.hidden).toBe(true);
    });

    it("plays only while there's somewhere to go", () => {
      const { track, scrolled, resize } = logos(784, { autoplay: true, interval: "5" });
      vi.advanceTimersByTime(20_000);
      expect(scrolled).not.toHaveBeenCalled();
      layOut(track, 200, 384);
      resize();
      vi.advanceTimersByTime(6_000);
      expect(scrolled).toHaveBeenCalled();
    });

    it("hides a component's own buttons too, wherever they are", () => {
      const { root, track, resize } = page({}, 3, false, (strip) => {
        const own = strip.ownerDocument.createElement("div");
        own.setAttribute("data-wf-carousel-controls", "");
        own.hidden = true;
        strip.before(own);
        layOut(strip, 200, 584);
      });
      const all = [...root.querySelectorAll<HTMLElement>("[data-wf-carousel-controls]")];
      expect(all).toHaveLength(2);
      expect(all.map((each) => each.hidden)).toEqual([true, true]);
      layOut(track, 200, 184);
      resize();
      expect(all.map((each) => each.hidden)).toEqual([false, false]);
    });

    it("leaves a fading one its buttons: its slides are in one place, never all in view", () => {
      const { button } = page({ change: "fade" }, 3, false, (track) => layOut(track, 0, 784));
      expect(button("next").parentElement?.hidden).toBe(false);
    });
  });

  it("names a Row's slides, not the figures in them, which their captions name (#1667)", () => {
    const window = openWindow() as unknown as typeof globalThis;
    const { emptyImage: _canvasOnly, ...context } = EDITOR_RENDER_CONTEXT;
    window.document.body.innerHTML = renderNodesToHtml(
      [
        {
          type: "Gallery",
          props: {
            id: "gallery",
            variant: "row",
            images: [1, 2].map((n) => ({
              type: "GalleryImage",
              props: { id: `image-${n}`, image: { mediaId: "photo" }, caption: `Caption ${n}` },
            })),
          },
        },
      ],
      siteLibrary,
      {
        ...context,
        image: () => ({
          sources: [],
          src: "photo.jpg",
          fallback: { type: "image/jpeg", srcset: "photo.jpg 640w" },
          alt: "",
          width: 640,
          height: 480,
        }),
      },
    );
    runBehaviour("carousel", window, {});

    const slides = [...window.document.querySelectorAll("[data-wf-carousel-track] > *")];
    expect(slides.map((each) => each.getAttribute("aria-label"))).toEqual(["1 of 2", "2 of 2"]);
    const figures = slides.map((each) => each.querySelector(":scope > figure"));
    expect(figures.map((each) => each?.querySelector("figcaption")?.textContent)).toEqual([
      "Caption 1",
      "Caption 2",
    ]);
    for (const figure of figures) {
      expect(figure?.getAttributeNames()).toEqual(["class"]);
    }
  });

  describe("dots (#1543)", () => {
    it.each(["above", "under"])("has one for each slide, %s the slides", (dots) => {
      const { root, button, status, document } = page({ dots });
      const { all, names, marked } = dotsOf(root);

      expect(root.querySelector<HTMLElement>("[data-wf-carousel-dots]")?.hidden).toBe(false);
      expect(names()).toEqual(["Slide 1 of 3", "Slide 2 of 3", "Slide 3 of 3"]);
      expect(marked()).toEqual(["Slide 1 of 3"]);

      all()[2]?.focus();
      all()[2]?.click();
      expect(root.dataset.current).toBe("2");
      expect(status()?.textContent).toBe("3 of 3");
      expect(marked()).toEqual(["Slide 3 of 3"]);
      expect(document.activeElement).toBe(all()[2]);

      button("next").click();
      expect(marked()).toEqual(["Slide 1 of 3"]);
    });

    it("has none for one slide", () => {
      const { root } = page({ dots: "under" }, 1);

      expect(root.querySelector<HTMLElement>("[data-wf-carousel-dots]")?.hidden).toBe(true);
    });

    it("has one for each page of logos, and the buttons go from dot to dot", () => {
      const { root, button } = page({ variant: "logos", dots: "above" }, 10, false, (track) =>
        layOut(track, 292, 1_152),
      );
      const { all, names, marked } = dotsOf(root);

      expect(names()).toEqual([
        "Slides 1 to 4 of 10",
        "Slides 5 to 8 of 10",
        "Slides 7 to 10 of 10",
      ]);
      all()[2]?.click();
      expect(root.dataset.current).toBe("6");
      button("previous").click();
      expect(root.dataset.current).toBe("4");
      expect(marked()).toEqual(["Slides 5 to 8 of 10"]);
    });

    it.each([3, 4])("has none while every logo is in view: %i", (count) => {
      const { root } = page({ variant: "logos", dots: "above" }, count, false, (track) =>
        layOut(track, 292, 1_152),
      );

      expect(root.querySelector<HTMLElement>("[data-wf-carousel-dots]")?.hidden).toBe(true);
    });

    it("marks the nearest one after a swipe", () => {
      const { root, track, window } = page({ dots: "under" }, 3, false, (strip) =>
        layOut(strip, 416, 400),
      );

      track.scrollLeft = 400;
      track.dispatchEvent(new window.Event("scroll"));
      vi.advanceTimersByTime(150);
      expect(dotsOf(root).marked()).toEqual(["Slide 2 of 3"]);
    });

    it("leaves the strip where a visitor scrolls it after a press, between two dots", () => {
      const { root, track, window, button, scrolled } = page(
        { variant: "logos", dots: "above" },
        10,
        false,
        (strip) => layOut(strip, 292, 1_152),
      );

      button("next").click();
      expect(scrolled).toHaveBeenLastCalledWith({ left: 1_168 });
      scrolled.mockClear();
      track.dispatchEvent(new window.Event("wheel"));
      track.scrollLeft = 1_460;
      track.dispatchEvent(new window.Event("scroll"));
      vi.advanceTimersByTime(5_000);
      expect(dotsOf(root).marked()).toEqual(["Slides 5 to 8 of 10"]);
      expect(scrolled).not.toHaveBeenCalled();
    });

    it("follows the strip's width, keeping the focus on a dot", () => {
      const { root, track, document, resize } = page(
        { variant: "logos", dots: "above" },
        10,
        false,
        // Two in view, on a phone.
        (strip) => layOut(strip, 179.5, 343),
      );
      const { all, names, marked } = dotsOf(root);
      expect(names()).toHaveLength(5);

      all()[4]?.focus();
      layOut(track, 292, 1_152);
      track.scrollLeft = 1_752;
      resize();
      expect(names()).toHaveLength(3);
      expect(marked()).toEqual(["Slides 7 to 10 of 10"]);
      // Its dot has gone: the last one has the focus.
      expect(document.activeElement).toBe(all()[2]);

      // A change of height alone (a picture that arrived) leaves them as they are.
      const before = all();
      resize();
      expect(all()).toEqual(before);
    });
  });

  describe("fading (#1543)", () => {
    const shown = (track: HTMLElement) =>
      [...track.children].flatMap((slide, index) => (slide.hasAttribute("inert") ? [] : [index]));
    const waiting = (track: HTMLElement) =>
      [...track.children].flatMap((slide, index) =>
        slide.hasAttribute("data-waiting") ? [index] : [],
      );

    it("shows one slide, the others out of reach, and scrolls nothing", () => {
      const { track, button, status, scrolled } = page({ change: "fade" });

      expect(track.hasAttribute("data-fading")).toBe(true);
      expect(track.tabIndex).toBe(-1);
      expect(shown(track)).toEqual([0]);
      button("next").click();
      expect(shown(track)).toEqual([1]);
      expect(status()?.textContent).toBe("2 of 3");
      button("previous").click();
      button("previous").click();
      expect(shown(track)).toEqual([2]);
      expect(scrolled).not.toHaveBeenCalled();
    });

    it("keeps slides not reached yet waiting, and loads a slide's pictures as it's brought in", () => {
      const { track, button } = page({ change: "fade", dots: "under" }, 6, false, (strip) => {
        for (const slide of strip.children) slide.innerHTML = '<img loading="lazy" alt="">';
      });
      const loading = (index: number) =>
        track.children[index]?.querySelector("img")?.getAttribute("loading");

      // The first, and those either side of it, load as the page's other pictures do.
      expect(waiting(track)).toEqual([2, 3, 4]);
      expect(loading(1)).toBe("lazy");
      button("next").click();
      expect(waiting(track)).toEqual([3, 4]);
      expect(loading(2)).toBe("eager");
      expect(loading(3)).toBe("lazy");
    });

    it("moves the focus to the strip when the slide it's in goes out of reach", () => {
      const { track, document, window } = page({ change: "fade" }, 3, false, (strip) => {
        for (const slide of strip.children) slide.innerHTML = '<a href="#more">More</a>';
      });
      const link = track.querySelector("a");

      link?.focus();
      link?.dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
      expect(shown(track)).toEqual([1]);
      expect(document.activeElement).toBe(track);
    });

    it("shows the slide a link goes to, or that holds what it goes to", () => {
      const { root, track, window } = page({ change: "fade", dots: "under" }, 4, false, (strip) => {
        const [, second, third] = strip.children;
        if (second === undefined || third === undefined) throw new Error("Too few slides");
        second.innerHTML = '<p id="offer">Offer</p>';
        third.id = "our-shop";
        const view = strip.ownerDocument.defaultView;
        if (view !== null) view.location.hash = "#our-shop";
      });
      const go = (hash: string) => {
        window.location.hash = hash;
        window.dispatchEvent(new window.Event("hashchange"));
      };

      expect(shown(track)).toEqual([2]);
      expect(dotsOf(root).marked()).toEqual(["Slide 3 of 4"]);
      go("#offer");
      expect(shown(track)).toEqual([1]);
      // Not one of its slides', or not encoded right: it stays.
      go("#elsewhere");
      go("#100%");
      expect(shown(track)).toEqual([1]);
    });

    it("shows a link's slide again when the same link is followed again (#2984)", () => {
      const { track, window, button } = page({ change: "fade" }, 4, false, (strip) => {
        const third = strip.children[2];
        if (third !== undefined) third.id = "our-shop";
      });
      window.location.hash = "#our-shop";
      window.dispatchEvent(new window.Event("hashchange"));
      button("next").click();
      expect(shown(track)).toEqual([3]);

      window.dispatchEvent(new window.Event("wf-same-link"));
      expect(shown(track)).toEqual([2]);
    });

    it("isn't taken back to the first slide by its strip's last scroll", () => {
      const { root, track, window, button } = page({ change: "fade" });

      // Scrolled before the script ran, the strip goes back to its start as it stops being one.
      track.dispatchEvent(new window.Event("scroll"));
      button("next").click();
      track.dispatchEvent(new window.Event("scroll"));
      vi.advanceTimersByTime(150);
      expect(root.dataset.current).toBe("1");
    });

    it("slides logos all the same: several are in view", () => {
      const { track } = page({ variant: "logos", change: "fade" });

      expect(track.hasAttribute("data-fading")).toBe(false);
    });

    describe("a swipe", () => {
      /** A carousel that fades with a link and a button in each slide, and a swipe across it. */
      const swipeable = () => {
        const opened = page({ change: "fade" }, 3, false, (strip) => {
          for (const slide of strip.children) {
            slide.innerHTML = '<a href="#more">More</a><button type="button">Play</button>';
          }
        });
        const { track, window } = opened;
        const swipe = (
          [x, y]: readonly [number, number],
          { on = "a", type = "touch" }: { on?: string; type?: string } = {},
        ) => {
          const target = track.querySelector(on);
          const at = (name: string, clientX: number, clientY: number) =>
            target?.dispatchEvent(
              new window.PointerEvent(name, {
                clientX,
                clientY,
                pointerType: type,
                isPrimary: true,
                bubbles: true,
              }),
            );
          at("pointerdown", 200, 200);
          at("pointerup", 200 + x, 200 + y);
        };
        /** Clicks the first slide's link, and says whether it would open. */
        const opens = () => {
          const click = new window.MouseEvent("click", { bubbles: true, cancelable: true });
          track.querySelector("a")?.dispatchEvent(click);
          return !click.defaultPrevented;
        };
        return { ...opened, swipe, opens };
      };

      it("goes to the next slide or the previous, and says which shows", () => {
        const { track, swipe, status } = swipeable();

        swipe([-80, 10]);
        expect(shown(track)).toEqual([1]);
        expect(status()?.textContent).toBe("2 of 3");
        swipe([80, 10]);
        expect(shown(track)).toEqual([0]);
      });

      it("goes the other way where text runs from right to left (#2984)", () => {
        const { track, swipe } = swipeable();
        track.style.direction = "rtl";

        swipe([80, 10]);
        expect(shown(track)).toEqual([1]);
        swipe([-80, 10]);
        expect(shown(track)).toEqual([0]);
      });

      it.each([
        ["too short", [-30, 0], {}],
        ["mostly up or down", [-80, 120], {}],
        ["with a mouse", [-80, 0], { type: "mouse" }],
        ["that starts on a button", [-80, 0], { on: "button" }],
      ] as const)("does nothing %s", (_name, by, options) => {
        const { track, swipe, opens } = swipeable();

        swipe(by, options);
        expect(shown(track)).toEqual([0]);
        expect(opens()).toBe(true);
      });

      it("opens no link it ends on, while a tap still does", () => {
        const { swipe, opens } = swipeable();

        swipe([-80, 0]);
        expect(opens()).toBe(false);
        swipe([-80, 0]);
        vi.advanceTimersByTime(300);
        expect(opens()).toBe(true);
        swipe([0, 0]);
        expect(opens()).toBe(true);
      });

      it("is given up when the browser takes it to scroll the page", () => {
        const { track, window, swipe } = swipeable();

        track.addEventListener("pointerdown", () => {
          track.dispatchEvent(new window.Event("pointercancel"));
        });
        swipe([-80, 0]);
        expect(shown(track)).toEqual([0]);
      });
    });
  });

  describe("playing automatically", () => {
    it("moves on every interval without announcing it, until its button stops it", () => {
      const { root, button, status } = page({ autoplay: true, interval: "5" });

      expect(root.hasAttribute("data-playing")).toBe(true);
      expect(status()?.getAttribute("aria-live")).toBe("off");
      expect(button("play").getAttribute("aria-label")).toBe("Stop the slides");
      vi.advanceTimersByTime(5_000);
      expect(root.dataset.current).toBe("1");
      expect(status()?.textContent).toBe("");

      button("play").click();
      expect(root.hasAttribute("data-playing")).toBe(false);
      expect(button("play").getAttribute("aria-label")).toBe("Play the slides");
      expect(status()?.getAttribute("aria-live")).toBe("polite");
      vi.advanceTimersByTime(20_000);
      expect(root.dataset.current).toBe("1");
    });

    it("pauses while the pointer or the focus is in it", () => {
      const { root, window, track } = page({ autoplay: true, interval: "5" });

      root.dispatchEvent(new window.Event("mouseenter"));
      vi.advanceTimersByTime(10_000);
      expect(root.dataset.current).toBeUndefined();
      root.dispatchEvent(new window.Event("mouseleave"));
      vi.advanceTimersByTime(5_000);
      expect(root.dataset.current).toBe("1");

      track.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
      vi.advanceTimersByTime(10_000);
      expect(root.dataset.current).toBe("1");
    });

    it("starts from its button though the focus is on it", () => {
      const { root, window, button } = page({ autoplay: true, interval: "5" });

      button("play").dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
      button("play").click();
      button("play").click();
      vi.advanceTimersByTime(5_000);
      expect(root.dataset.current).toBe("1");
    });

    it("never plays for a visitor who prefers reduced motion", () => {
      const { root, button } = page({ autoplay: true, interval: "5" }, 3, true);

      expect(root.hasAttribute("data-playing")).toBe(false);
      expect(button("play").getAttribute("aria-label")).toBe("Play the slides");
      vi.advanceTimersByTime(20_000);
      expect(root.dataset.current).toBeUndefined();
    });
  });
});
