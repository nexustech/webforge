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

/** A page of its own with a Carousel of `count` slides, with `attributes` set on it, and `carousel.js` run. */
function page(
  props: Record<string, unknown> = {},
  count = 3,
  reducedMotion = false,
  attributes: Readonly<Record<string, string>> = {},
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
  for (const [name, value] of Object.entries(attributes)) {
    document.querySelector("[data-wf-carousel]")?.setAttribute(name, value);
  }
  const scrolled = vi.fn();
  track.scrollTo = scrolled as typeof track.scrollTo;
  runBehaviour("carousel", window, { setInterval, clearInterval });
  const root = document.querySelector<HTMLElement>("[data-wf-carousel]");
  if (root === null) throw new Error("No carousel");
  const button = (name: string) => {
    const found = root.querySelector<HTMLButtonElement>(`[data-wf-carousel-${name}]`);
    if (found === null) throw new Error(`No ${name} button`);
    return found;
  };
  const status = () => root.querySelector("[data-wf-carousel-status]");
  return { document, window, root, track, button, status, scrolled };
}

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

  it("keeps the buttons hidden for one slide: there's nowhere to go", () => {
    const { root } = page({}, 1);

    expect(root.querySelector<HTMLElement>("[data-wf-carousel-controls]")?.hidden).toBe(true);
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
    const { root, track, document, button, status, scrolled } = page({ variant: "logos" }, 10);
    // Four in view: slides 100 px apart (84 px and a 16 px gap) in a 384 px strip, 984 px long,
    // which scrolls 600 px at most: slide 7 is the last a page can start at.
    const slides = [...document.querySelectorAll<HTMLElement>(".site-carousel-slide")];
    slides.forEach((slide, index) => {
      Object.defineProperty(slide, "offsetLeft", { value: index * 100 });
      Object.defineProperty(slide, "offsetWidth", { value: 84 });
    });
    Object.defineProperty(track, "clientWidth", { value: 384 });
    Object.defineProperty(track, "scrollWidth", { value: 984 });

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
    /** Lays `slides` out `step` px apart (16 px of it a gap) in a strip `width` px wide. */
    const layOut = (track: HTMLElement, step: number, width: number) => {
      const slides = [...track.children];
      slides.forEach((slide, index) => {
        Object.defineProperty(slide, "offsetLeft", { value: index * step });
        Object.defineProperty(slide, "offsetWidth", { value: step - 16 });
      });
      Object.defineProperty(track, "clientWidth", { value: width });
      Object.defineProperty(track, "scrollWidth", { value: slides.length * step - 16 });
    };

    it("shows the last logo whole: four in view are a little wider than the strip", () => {
      const { root, track, window, button, status, scrolled } = page({ variant: "logos" }, 10);
      // A quarter of 1,152 px each and a 16 px gap, as measured on an exported page.
      layOut(track, 304, 1_152);

      button("previous").click();
      expect(status()?.textContent).toBe("7 to 10 of 10");
      // Not logo 7's own place (1,824), which cuts 48 px off logo 10.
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
      const { root, track, button, status, scrolled } = page({ variant: "logos" }, 20, false, {
        "data-wf-carousel-step": "item",
      });
      layOut(track, 269, 1_152);

      button("next").click();
      expect(root.dataset.current).toBe("1");
      expect(status()?.textContent).toBe("2 to 5 of 20");
      button("previous").click();
      button("previous").click();
      // Every picture can be reached: the last four, at the strip's end.
      expect(status()?.textContent).toBe("17 to 20 of 20");
      expect(scrolled).toHaveBeenLastCalledWith({ left: 4_212 });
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
