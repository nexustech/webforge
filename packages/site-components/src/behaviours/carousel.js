// Carousels (2.10, G9). Without the script a carousel is a strip of slides that swipes and scrolls
// by itself, its slides snapping into place. The script shows the previous and next buttons (which
// go round from the last slide to the first), moves with the arrow keys while the focus is in the
// carousel, names each slide "2 of 5" for screen readers and says which one shows after a move.
// Where several slides show at once (logos), the buttons move by what's in view, the last page
// full rather than one logo alone, and say which slides show ("5 to 8 of 10"); one marked
// `data-wf-carousel-step="item"` moves by one slide instead. While all of them are in view there's
// nowhere to go: the buttons and dots are hidden, and it doesn't play.
// One with dots has one for each place the buttons stop, to see where it is and go there; its buttons
// then go from dot to dot. One that fades has every slide in one place, only the current one
// showing and in reach, and moves on a swipe of its own, as there's no strip to scroll. A link to a
// slide in it shows that slide, however often it's followed (same-link.js).
// Where text runs from right to left, the next slide is on the left: the keys and a swipe follow.
// One set to play automatically moves on every few seconds, with a button to stop it that comes
// first (WCAG 2.2.2); it pauses while the pointer or the focus is in it, and never plays when the
// visitor prefers reduced motion.
(() => {
  /** How long the strip goes without scrolling before it counts as at rest, in ms. */
  const REST = 150;
  /**
   * How long a move's scroll may take to get where it's going, in ms. After that the strip is put
   * back where the current slide starts, if it isn't there (a resize moved the slides, or WebKit
   * dropped a smooth scroll that another interrupted), and its rests count again. WebKit took over
   * a second for one slide on a busy machine.
   */
  const ARRIVE = 3000;
  /** A swipe at least this long, in CSS pixels, moves a carousel that fades. */
  const SWIPE = 50;
  /** How long after a swipe a click is still its own, in ms: it opens no link on the slide. */
  const CLICK = 300;
  /** The page's #anchor, decoded: as it is when it isn't encoded right ("#100%"). */
  const hashId = () => {
    const hash = window.location.hash.slice(1);
    try {
      return decodeURIComponent(hash);
    } catch {
      return hash;
    }
  };
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

  for (const root of document.querySelectorAll("[data-wf-carousel]")) {
    const track = root.querySelector("[data-wf-carousel-track]");
    const controls = root.querySelectorAll("[data-wf-carousel-controls]");
    const status = root.querySelector("[data-wf-carousel-status]");
    const dots = root.querySelector("[data-wf-carousel-dots]");
    const fades = root.hasAttribute("data-wf-carousel-fade");
    if (!(root instanceof HTMLElement) || !(track instanceof HTMLElement)) {
      continue;
    }
    const slides = [...track.children].filter((slide) => slide instanceof HTMLElement);
    const total = slides.length;
    /** "2 of 5", from the carousel's own wording. */
    const position = (/** @type {number} */ index, one = root.dataset.slideOf) =>
      (one ?? "{n} of {total}").replace("{n}", String(index + 1)).replace("{total}", String(total));
    /** How far along the strip slide `index` starts: below 0 where text runs from right to left. */
    const along = (/** @type {number} */ index) =>
      (slides[index]?.offsetLeft ?? 0) - (slides[0]?.offsetLeft ?? 0);
    /** Whether the slides run from right to left, as the text there does: the next is on the left. */
    const rightToLeft = () => window.getComputedStyle(track).direction === "rtl";
    /** How many slides show at once: one, or several logos. */
    const inView = () => {
      const step = Math.abs(along(1));
      const gap = step - (slides[0]?.offsetWidth ?? 0);
      return step > 0 ? Math.max(1, Math.round((track.clientWidth + gap) / step)) : 1;
    };
    /**
     * What shows from slide `index`: "2 of 5", or "5 to 8 of 10" when several do. In the carousel's
     * own wording, or a dot's.
     */
    const showing = (
      /** @type {number} */ index,
      one = root.dataset.slideOf,
      several = root.dataset.slidesOf,
    ) => {
      const to = Math.min(index + inView(), total);
      if (to === index + 1) return position(index, one);
      return (several ?? "{from} to {to} of {total}")
        .replace("{from}", String(index + 1))
        .replace("{to}", String(to))
        .replace("{total}", String(total));
    };
    slides.forEach((slide, index) => {
      slide.setAttribute("role", "group");
      slide.setAttribute("aria-roledescription", root.dataset.slideLabel ?? "slide");
      slide.setAttribute("aria-label", position(index));
    });
    /** How far the strip can scroll. */
    const furthest = () => track.scrollWidth - track.clientWidth;
    if (total < 2) {
      // Nowhere for the buttons to go. One slide wider than the strip still scrolls, so the strip is
      // a stop for Tab then, and only then.
      const updateStop = () => {
        track.tabIndex = !fades && furthest() > 1 ? 0 : -1;
      };
      updateStop();
      if (typeof ResizeObserver === "function") {
        const observer = new ResizeObserver(updateStop);
        for (const each of [track, ...slides]) observer.observe(each);
      }
      continue;
    }
    /**
     * The last slide a move can go to: where the last page is full (several logos at once), and
     * never the first of a strip that scrolls at all, or its end couldn't be reached. The first of
     * one that has a width and doesn't scroll. A pixel is a width rounded up, not somewhere to go.
     */
    const lastStart = () => {
      const scrolls = furthest() > 1;
      if (!fades && !scrolls && track.clientWidth > 0) return 0;
      return Math.max(total - inView(), scrolls ? 1 : 0);
    };
    /**
     * Where the strip scrolls to show slide `index`: its own place, and for the last a move can go
     * to, the strip's end. Where the slides in view don't fit it exactly, the last one would
     * otherwise be cut off (#1646). Its own place when the strip can't tell (no layout).
     */
    const place = (/** @type {number} */ index) => {
      const end = furthest();
      const own = along(index);
      return end > 0 && index > 0 && index >= lastStart() ? end * Math.sign(own) : own;
    };
    /** Whether the buttons move by one slide, however many are in view, not by what's in view. */
    const oneByOne = root.dataset.wfCarouselStep === "item";
    /**
     * The slides a move can stop at, first to last: every one, or a page of what's in view apart,
     * the last page full. The pages are counted from the first slide when each has a dot, and from
     * the current one otherwise.
     */
    const stops = () => {
      const last = lastStart();
      const step = oneByOne ? 1 : inView();
      const found = [0];
      const from = dots === null ? Math.min(current, last) % step : 0;
      for (let at = from || step; at < last; at += step) found.push(at);
      if (last > 0) found.push(last);
      return found;
    };

    let current = 0;
    /** Set while the strip is scrolling: it then says where it came to rest (see below). */
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let resting;
    /**
     * Where a move is scrolling the strip to, until it gets there, is scrolled by hand, or has had
     * `ARRIVE` ms to get there.
     */
    /** @type {number | null} */
    let heading = null;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let arriving;
    /** The strip is no longer on its way anywhere, so nothing is to put it back where it was going. */
    const settle = () => {
      heading = null;
      clearTimeout(arriving);
    };
    /** Which stop of `list` it's at, or past: a resize can leave it between two. */
    const stopAt = (/** @type {number[]} */ list) =>
      list.filter((stop) => stop <= current).length - 1;
    /** Marks the dot of the stop it's at. */
    const markDot = () => {
      if (dots === null) return;
      const at = stopAt(stops());
      [...dots.children].forEach((dot, index) => {
        if (index === at) dot.setAttribute("aria-current", "true");
        else dot.removeAttribute("aria-current");
      });
    };
    /**
     * Draws a dot for each stop, named by what it shows: copies of the first, added and taken away
     * at the end, so a dot with the focus keeps it unless its stop has gone.
     */
    const drawDots = () => {
      const first = dots?.firstElementChild;
      if (!(dots instanceof HTMLElement) || first == null) return;
      const list = stops();
      while (dots.children.length < list.length) dots.append(first.cloneNode(true));
      while (dots.children.length > list.length) {
        const gone = dots.lastElementChild;
        const previous = gone?.previousElementSibling;
        if (gone === document.activeElement && previous instanceof HTMLElement) previous.focus();
        gone?.remove();
      }
      list.forEach((stop, index) => {
        const name = showing(stop, dots.dataset.labelOne, dots.dataset.labelSeveral);
        dots.children[index]?.setAttribute("aria-label", name);
      });
      markDot();
    };
    /** Whether there's anywhere to go: not where every slide is in view (logos that all fit). */
    const canMove = () => stops().length > 1;
    /** Starts or stops the slides' playing, where they play by themselves (below). */
    let updatePlaying = () => {};
    /**
     * Shows the buttons and dots, its own and a component's, only while there's somewhere to go,
     * and draws the dots. The strip is a stop for Tab only then, as there's nothing to scroll.
     */
    const updateControls = () => {
      const moves = canMove();
      drawDots();
      if (!fades) track.tabIndex = moves ? 0 : -1;
      for (const each of [...controls, dots]) {
        if (!(each instanceof HTMLElement)) continue;
        // The focus would be lost with the button it's on.
        if (!moves && each.contains(document.activeElement)) track.focus({ preventScroll: true });
        each.hidden = !moves;
      }
      updatePlaying();
    };
    /** Slide `index` is now the current one, for the carousel's styles and its dots too. */
    const setCurrent = (/** @type {number} */ index) => {
      current = index;
      root.dataset.current = String(index);
      markDot();
    };
    /**
     * Shows slide `index` of a carousel that fades: the others are out of view and out of reach.
     * Its neighbours are brought in too, so their pictures are ready for the next move. A slide
     * brought in loads its pictures at once: WebKit doesn't notice that they've come near.
     */
    const fadeTo = (/** @type {number} */ index) => {
      for (const near of [index, (index + 1) % total, (index - 1 + total) % total]) {
        const slide = slides[near];
        if (slide === undefined || !slide.hasAttribute("data-waiting")) continue;
        slide.removeAttribute("data-waiting");
        for (const image of slide.querySelectorAll("img")) image.setAttribute("loading", "eager");
      }
      // The focus would be lost with a slide that goes out of reach.
      const focused = slides.findIndex((slide) => slide.contains(document.activeElement));
      if (focused !== -1 && focused !== index) track.focus({ preventScroll: true });
      slides.forEach((slide, at) => {
        slide.toggleAttribute("inert", at !== index);
      });
    };
    /** Goes to slide `index`, one of the `stops`. `announce` says what shows if asked. */
    const goTo = (/** @type {number} */ index, /** @type {boolean} */ announce) => {
      setCurrent(index);
      if (announce && status !== null) {
        status.textContent = showing(current);
      }
      if (fades) {
        fadeTo(current);
        return;
      }
      // A scroll before this move may still be about to say where it rested: this move decides.
      clearTimeout(resting);
      // The strip's CSS sets how: smoothly, or at once for a visitor who prefers less motion.
      const left = place(current);
      // Already there (logos that all fit, say), it doesn't scroll, so nothing would arrive.
      settle();
      if (Math.abs(left - track.scrollLeft) > 1) {
        heading = left;
        arriving = setTimeout(() => {
          heading = null;
          const start = place(current);
          if (Math.abs(track.scrollLeft - start) > 1) track.scrollTo({ left: start });
        }, ARRIVE);
      }
      track.scrollTo({ left });
    };
    /** Goes `by` stops on (back if negative), and round past either end. */
    const move = (/** @type {1 | -1} */ by, /** @type {boolean} */ announce) => {
      const list = stops();
      goTo(list[(stopAt(list) + by + list.length) % list.length] ?? 0, announce);
    };
    /**
     * The slide it's at with the strip scrolled to `left`: the nearest one a move can go to, or
     * the nearest dot's.
     */
    const nearestTo = (/** @type {number} */ left) => {
      let nearest = 0;
      const last = lastStart();
      for (const index of dots === null ? slides.keys() : stops()) {
        if (index > last) break;
        if (Math.abs(place(index) - left) < Math.abs(place(nearest) - left)) nearest = index;
      }
      return nearest;
    };
    // A swipe or a scroll by hand moves the current slide too: the one nearest the start, once the
    // strip has come to rest. Not while it moves: a smooth scroll the buttons started may still be
    // passing other slides, as a quick run of presses would leave it (in Firefox, #330), and the
    // buttons' own moves already say where it is going. Nor on the way to where a move sends it:
    // WebKit fires a smooth scroll's events far apart, so a pause in them isn't a rest (#334).
    track.addEventListener(
      "scroll",
      () => {
        // One that fades scrolls only as its strip goes, if it had been scrolled before.
        if (fades) return;
        clearTimeout(resting);
        resting = setTimeout(() => {
          const left = track.scrollLeft;
          if (heading !== null) {
            // Arrived, the current slide is the move's already.
            if (Math.abs(left - heading) <= 1) settle();
            return;
          }
          setCurrent(nearestTo(left));
        }, REST);
      },
      { passive: true },
    );
    // Scrolled by hand (a swipe, the wheel, the scroll bar, the keyboard, or the focus moving to a
    // slide's link), the strip goes where it's taken, not where the last move was sending it. The
    // focus on the strip itself scrolls nothing, so the move still decides: in WebKit, whose
    // smooth scroll pauses on the way, its rest would otherwise be taken half way there (#1695).
    for (const type of ["pointerdown", "wheel", "touchstart", "keydown", "focusin"]) {
      track.addEventListener(
        type,
        (event) => {
          if (type === "focusin" && event.target === track) return;
          settle();
        },
        { passive: true },
      );
    }
    // The keyboard brings in the slide it goes to, whole: a browser leaves one that shows in part
    // where it is (#1667). Not a press, which would lose the link it's on as the strip moves.
    track.addEventListener("focusin", (event) => {
      const { target } = event;
      if (fades || !(target instanceof Element) || !target.matches(":focus-visible")) return;
      const slide = slides.find((each) => each.contains(target));
      if (slide === undefined) return;
      // The strip alone: the page is the browser's to scroll.
      const [whole, strip] = [slide.getBoundingClientRect(), track.getBoundingClientRect()];
      const before = Math.min(0, whole.left - strip.left);
      const after = Math.max(0, whole.right - strip.right);
      // One wider than the strip is over both its edges, with nowhere better to go.
      if (after - before > 1 && before * after === 0) track.scrollBy({ left: before + after });
    });
    root.querySelector("[data-wf-carousel-previous]")?.addEventListener("click", () => {
      move(-1, true);
    });
    root.querySelector("[data-wf-carousel-next]")?.addEventListener("click", () => {
      move(1, true);
    });
    dots?.addEventListener("click", (event) => {
      const at = [...dots.children].findIndex(
        (dot) => event.target instanceof Node && dot.contains(event.target),
      );
      const stop = stops()[at];
      if (stop !== undefined) goTo(stop, true);
    });
    if (!fades && typeof ResizeObserver === "function") {
      // A phone turned on its side can show four logos where it showed two: other stops, so other
      // dots, or nowhere to go. So can a tab that's opened, whose strip had no width until then, and
      // a picture that arrives in a slide as wide as what's in it. Where the strip has scrolled to
      // says which it's at, unless a move is on its way.
      const widths = () => `${track.clientWidth} ${track.scrollWidth}`;
      let known = widths();
      const observer = new ResizeObserver(() => {
        if (widths() === known) return;
        known = widths();
        const at = heading === null ? nearestTo(track.scrollLeft) : Math.min(current, lastStart());
        if (at !== current) setCurrent(at);
        updateControls();
      });
      for (const each of [track, ...slides]) observer.observe(each);
    }
    if (fades) {
      // Every slide in one place (the strip's classes for `data-fading`), those further off than
      // the next and the previous one waiting, so their pictures aren't loaded yet.
      slides.forEach((slide, index) => {
        slide.toggleAttribute("inert", index > 0);
        slide.toggleAttribute("data-waiting", index > 1 && index < total - 1);
      });
      track.setAttribute("data-fading", "");
      // Nothing scrolls, so it's no stop for Tab; it can still take the focus from a slide's link.
      track.tabIndex = -1;
      // A swipe on a touch screen (or a drag with a pen), as the lightbox has: left for the next
      // slide, right for the previous, or the other way round from right to left. Up and down
      // stays the page's.
      /** @type {{ x: number, y: number } | null} */
      let start = null;
      let swiped = false;
      track.addEventListener("pointerdown", (event) => {
        const pressed = event.target instanceof Element ? event.target : null;
        const own = pressed?.closest("button, input, select, textarea, label, summary") != null;
        start =
          event.pointerType === "mouse" || !event.isPrimary || own
            ? null
            : { x: event.clientX, y: event.clientY };
        swiped = false;
      });
      track.addEventListener("pointercancel", () => {
        start = null;
      });
      track.addEventListener("pointerup", (event) => {
        if (start === null || !event.isPrimary) return;
        const across = event.clientX - start.x;
        const down = event.clientY - start.y;
        start = null;
        if (Math.abs(across) < SWIPE || Math.abs(across) <= Math.abs(down)) return;
        swiped = true;
        setTimeout(() => {
          swiped = false;
        }, CLICK);
        move(across < 0 !== rightToLeft() ? 1 : -1, true);
      });
      track.addEventListener(
        "click",
        (event) => {
          if (!swiped) return;
          swiped = false;
          event.preventDefault();
          event.stopPropagation();
        },
        true,
      );
    }
    updateControls();
    if (fades) {
      // A link to a slide, or to something in one, shows it, as the page opens and after: the
      // browser alone would go to a slide that's out of view. A strip that slides scrolls to it.
      const followHash = () => {
        const id = hashId();
        const target = id === "" ? null : document.getElementById(id);
        const index = target === null ? -1 : slides.findIndex((slide) => slide.contains(target));
        if (target === null || index < 0) return;
        goTo(index, false);
        target.scrollIntoView();
      };
      window.addEventListener("hashchange", followHash);
      window.addEventListener("wf-same-link", followHash);
      followHash();
    }
    root.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      // With a modifier the keys are the browser's or the system's (Alt+Left goes back).
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !canMove()) return;
      event.preventDefault();
      move((event.key === "ArrowRight") !== rightToLeft() ? 1 : -1, true);
    });

    const interval = Number(root.dataset.interval);
    const play = root.querySelector("[data-wf-carousel-play]");
    if (!(interval > 0) || !(play instanceof HTMLElement)) {
      continue;
    }
    /** Stopped by its button (or by reduced motion), not just paused while in use. */
    let stopped = reducedMotion;
    let hovered = false;
    let focused = false;
    /** @type {ReturnType<typeof setInterval> | undefined} */
    let timer;
    const update = () => {
      const playing = !stopped && !hovered && !focused && canMove();
      root.toggleAttribute("data-playing", !stopped);
      // Moves while playing aren't announced: they'd interrupt whatever is being read.
      status?.setAttribute("aria-live", playing ? "off" : "polite");
      play.setAttribute(
        "aria-label",
        (stopped ? play.dataset.labelStart : play.dataset.labelStop) ?? "",
      );
      if (playing && timer === undefined) {
        timer = setInterval(() => move(1, false), interval);
      } else if (!playing && timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    play.addEventListener("click", () => {
      stopped = !stopped;
      // Started from its own button, it plays though the focus (and the pointer) is on it (APG).
      if (!stopped) {
        focused = false;
        hovered = false;
      }
      update();
    });
    root.addEventListener("mouseenter", () => {
      hovered = true;
      update();
    });
    root.addEventListener("mouseleave", () => {
      hovered = false;
      update();
    });
    root.addEventListener("focusin", () => {
      focused = true;
      update();
    });
    root.addEventListener("focusout", (event) => {
      focused = event.relatedTarget instanceof Node && root.contains(event.relatedTarget);
      update();
    });
    updatePlaying = update;
    update();
  }
})();
