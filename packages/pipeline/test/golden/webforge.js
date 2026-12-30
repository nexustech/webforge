/* webforge.js: behaviours for this site's components. Classic script, no modules. */

// Entrance animations (F-DS-5, G8). A section or element with an entrance has data-wf-entrance and
// classes that draw it hidden (faded, moved or shrunk) only once this script has marked the page
// with data-wf-animate and only until it has data-wf-shown. Without the script, in print, for
// search engines and for visitors who prefer less motion, everything shows as it is.
//
// The script runs after the page is first drawn (it is deferred), so what is already in view is
// marked shown before the page is marked: it never disappears to move in again. The rest moves in
// as it scrolls into view, once, as soon as any of it shows: then even the last line of a page
// comes in at the bottom. Once it has moved in, it gets data-wf-done, which ends its delay, so
// later changes to it don't wait: once nothing inside it is still moving in either (a Lively
// theme's cards come in one after another, 5.45), never waiting on what moves for good (a marquee)
// or on an entrance inside it, which is done by itself.
// Two and a half seconds at most, in case no transition ends: what still moves then is put where it
// was going, or it would stay hidden.
//
// What is in view is measured once the site's stylesheet has loaded: a deferred script can run
// before it (WebKit does, reading a slow disk), when the page is drawn unstyled and short. If the
// stylesheet never loads, nothing is hidden.
(() => {
  const targets = [...document.querySelectorAll("[data-wf-entrance]")].filter(
    (target) => target instanceof HTMLElement,
  );
  if (targets.length === 0) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true) return;
  if (typeof IntersectionObserver !== "function") return;

  /** What an entrance moves (its classes in motion.ts, and a Lively theme's cards). */
  const MOVED = ["opacity", "translate", "scale"];

  const start = () => {
    /** Shows `target`, moving it in if `moving`, else at once (in view as the page loads, printed). */
    const show = (/** @type {Element} */ target, /** @type {boolean} */ moving) => {
      /**
       * What still moves it, or something in it, in: each animation that ends, running, but none of
       * an entrance inside it. Undefined where the browser can't say. Read
       * from the page's animations, not getAnimations({ subtree: true }) on it, which a browser that
       * ignores the option would answer with its own alone, ending it before its cards.
       */
      const moves = () =>
        document.getAnimations?.().filter((each) => {
          const effect = /** @type {KeyframeEffect | null} */ (each.effect);
          return (
            each.playState === "running" &&
            effect?.target instanceof Element &&
            effect.target.closest("[data-wf-entrance]") === target &&
            effect.getComputedTiming().endTime !== Number.POSITIVE_INFINITY
          );
        });
      /** On each transition's end in it, until it's done. */
      const ended = (/** @type {Event} */ event) => {
        const moving = moves();
        // Without getAnimations, only its own transition's end counts, as before 5.45.
        if (moving ? moving.length === 0 : event.target === target) done();
      };
      const done = () => {
        // A card's hover later ends a transition in it too: no need to look at the page's then.
        target.removeEventListener("transitionend", ended);
        target.toggleAttribute("data-wf-done", true);
      };
      /**
       * Done now, with what still moves it in put where it was going: done alone doesn't end a
       * transition where no other replaces it (a plan of Pricing's). Never a transition of the
       * site owner's own in it, a bar that fills say.
       */
      const finish = () => {
        const entering =
          target.hasAttribute("data-wf-shown") && !target.hasAttribute("data-wf-done");
        for (const each of (entering && moves()) || []) {
          const { transitionProperty } = /** @type {CSSTransition} */ (each);
          if (MOVED.includes(transitionProperty)) each.finish();
        }
        done();
      };
      if (moving) {
        target.addEventListener("transitionend", ended);
        // In case no transition ends (the browser skipped it, or draws no frames): its longest delay
        // and run, and more: a section's 600 ms, its last card's 500 and their 700 (#2153).
        setTimeout(finish, 2500);
      } else {
        finish();
      }
      target.toggleAttribute("data-wf-shown", true);
    };
    const height = window.innerHeight || document.documentElement.clientHeight;
    const width = window.innerWidth || document.documentElement.clientWidth;
    const waiting = targets.filter((target) => {
      const rect = target.getBoundingClientRect();
      const inView = rect.bottom > 0 && rect.top < height && rect.right > 0 && rect.left < width;
      if (inView) show(target, false);
      return !inView;
    });

    const root = document.documentElement;
    // An element sliding in from the side mustn't widen the page while it waits. `clip`, unlike
    // `hidden`, makes no scroll container, so the sticky header still sticks.
    root.style.overflowX = "clip";
    root.toggleAttribute("data-wf-animate", true);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          show(entry.target, true);
          observer.unobserve(entry.target);
        }
      },
      // As soon as any of it is in view: a margin into the view would leave what ends the page,
      // never that far up, hidden for good.
      { threshold: 0 },
    );
    for (const target of waiting) observer.observe(target);
    // Printed, the page shows everything, what is part-way in included.
    window.addEventListener("beforeprint", () => {
      for (const target of targets) show(target, false);
    });
  };

  const loading = [...document.querySelectorAll('link[rel="stylesheet"]')].filter(
    (link) => link instanceof HTMLLinkElement && link.sheet === null,
  );
  let unloaded = loading.length;
  if (unloaded === 0) start();
  for (const link of loading) {
    link.addEventListener("load", () => {
      unloaded -= 1;
      if (unloaded === 0) start();
    });
  }
})();

// Back-to-top button (F-CM-9, 2.9b). Without the script it is a link to the top of the page, always
// there. With it, it shows once the visitor has scrolled a screen down, and takes them back to the
// top: smoothly, unless they prefer less motion. The page itself then takes the focus, so the next
// Tab starts again from the top and screen readers read on from there. It shows and hides the
// button's nav, its landmark, with it.
(() => {
  const nav = document.querySelector("[data-wf-back-to-top]");
  if (!(nav instanceof HTMLElement)) {
    return;
  }
  const show = () => {
    nav.hidden = window.scrollY < window.innerHeight;
  };
  nav.addEventListener("click", (event) => {
    event.preventDefault();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    const page = document.body;
    page.tabIndex = -1;
    page.focus({ preventScroll: true });
    page.addEventListener("blur", () => page.removeAttribute("tabindex"), { once: true });
  });
  window.addEventListener("scroll", show, { passive: true });
  show();
})();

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

// Click-to-load embeds (F-CM-4, B7, C8): a video or map from another site loads only when the
// visitor asks. Until then the page shows a placeholder and asks nothing of YouTube, Vimeo or the
// map's site; the click is the visitor's consent for that one embed. This script shows each
// placeholder's button and, on a click, puts the player or map in its place. Without it, the
// placeholder's link opens the video or map on its own site.
//
// A visitor who accepted everything in the consent banner (B7, 3.8) gets every embed at once. The
// banner marks the page with data-wf-consent-all on <html> (for a visitor who accepted before)
// and fires "webforge:consent-all" on the document when they accept now.
(() => {
  // The only addresses an embed may load: how each player's or map's starts (EMBED_SOURCES in
  // embed.ts; a test keeps them alike), so a changed page can't make this script load another
  // site, or another page of these.
  const SOURCES = [
    "https://www.youtube-nocookie.com/embed/",
    "https://player.vimeo.com/video/",
    "https://www.google.com/maps?",
    "https://www.openstreetmap.org/export/embed.html?",
  ];
  const PLAYERS = ["www.youtube-nocookie.com", "player.vimeo.com"];

  /**
   * @param {HTMLElement} embed
   * @param {boolean} play Whether the visitor pressed play, rather than accepted all embeds.
   */
  const load = (embed, play) => {
    const placeholder = embed.querySelector("[data-wf-embed-placeholder]");
    if (placeholder === null) {
      return;
    }
    let url;
    try {
      url = new URL(embed.dataset.src ?? "");
    } catch {
      return;
    }
    const href = url.href;
    if (!SOURCES.some((source) => href.startsWith(source))) {
      return;
    }
    // The visitor pressed play: start it, rather than ask for a second click.
    if (play && PLAYERS.includes(url.hostname)) {
      url.searchParams.set("autoplay", "1");
    }
    const frame = document.createElement("iframe");
    frame.src = url.href;
    frame.title = embed.dataset.title ?? "";
    frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
    frame.allowFullscreen = true;
    // YouTube's player needs to know which site embeds it; nothing more of the address is sent.
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    // Accepted with the rest, not asked for: a player or map below the fold waits until the
    // visitor scrolls to it, rather than all of them loading at once.
    if (!play) {
      frame.loading = "lazy";
    }
    // Inline: the site's stylesheet holds only the classes its pages use.
    frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0";
    placeholder.replaceWith(frame);
    embed.toggleAttribute("data-loaded", true);
    if (play) {
      frame.focus();
    }
  };

  const embeds = [...document.querySelectorAll("[data-wf-embed]")].filter(
    (embed) => embed instanceof HTMLElement,
  );
  const loadAll = () => {
    for (const embed of embeds) {
      load(/** @type {HTMLElement} */ (embed), false);
    }
  };

  for (const embed of embeds) {
    const controls = embed.querySelector("[data-wf-embed-controls]");
    const button = embed.querySelector("[data-wf-embed-load]");
    if (!(controls instanceof HTMLElement) || button === null) {
      continue;
    }
    controls.hidden = false;
    button.addEventListener("click", () => load(/** @type {HTMLElement} */ (embed), true));
  }

  document.addEventListener("webforge:consent-all", loadAll);
  if (document.documentElement.hasAttribute("data-wf-consent-all")) {
    loadAll();
  }
})();

// Forms (3.7, B6): a spam check besides the honeypot. A robot that fills a page's form in sends it
// the moment the page opens; a person takes longer than a few seconds to type anything. A form
// sent sooner than that after the page opened is held, and sent once the few seconds are up: a
// browser that filled it in and sent it at once loses nothing, and the visitor is told it is being
// sent (the form's status line, read out by screen readers). Pressing Send again meanwhile sends it
// once. Without the script, forms send as they are (the honeypot still works).
(() => {
  const opened = Date.now();
  const SOONEST_MS = 3000;
  for (const form of document.querySelectorAll("form.site-form[action]")) {
    if (!(form instanceof HTMLFormElement)) continue;
    let held = false;
    form.addEventListener("submit", (event) => {
      const wait = SOONEST_MS - (Date.now() - opened);
      if (wait <= 0) return;
      event.preventDefault();
      if (held) return;
      held = true;
      const status = form.querySelector("[data-wf-form-status]");
      if (status instanceof HTMLElement) status.textContent = form.dataset.sending ?? "";
      setTimeout(() => {
        if (status instanceof HTMLElement) status.textContent = "";
        form.requestSubmit();
      }, wait);
    });
  }
})();

// Gallery lightboxes (2.7a, G10), and the single-picture lightbox a page's Images that open larger
// share (3.20, #646). Without the script each image links to its full-size file. The script opens
// it large in its <dialog> instead, as a modal: the focus stays in it and the page behind is out of
// reach, Esc, its close button or a click beside it close it, and the focus goes back to the image
// clicked. In a gallery, the previous and next buttons, the arrow keys (Home and End for the first
// and last) and a swipe go through its images, round past either end; each move says which image
// shows ("3 of 8"). The single-picture lightbox has one picture at a time, so it has none of them.
// The large image has the image's own sources, as wide as the screen, so a phone loads a file its
// size; only the image shown is loaded. The <picture> is empty until then, as an <img> needs a src
// (#1924): the script adds the image when one opens and takes it out when the lightbox closes.
(() => {
  /** A horizontal swipe at least this long, in CSS pixels, moves to the next or previous image. */
  const SWIPE = 50;

  /**
   * Opens `items` large in `dialog`. `gallery` says whether they're a gallery's, to go through;
   * otherwise each opens alone, with its own caption.
   */
  const lightbox = (
    /** @type {HTMLDialogElement} */ dialog,
    /** @type {readonly HTMLAnchorElement[]} */ items,
    /** @type {boolean} */ gallery,
  ) => {
    const picture = dialog.querySelector("[data-wf-lightbox-picture]");
    const caption = dialog.querySelector("[data-wf-lightbox-caption]");
    const status = dialog.querySelector("[data-wf-lightbox-status]");
    if (!(picture instanceof HTMLElement)) return;
    // The large image, made once and put in the picture while it shows. Its look comes from the
    // picture's classes.
    const image = document.createElement("img");
    image.setAttribute("data-wf-lightbox-image", "");
    image.alt = "";
    const total = items.length;
    let current = 0;
    /** The image clicked, which gets the focus back when the lightbox closes. */
    /** @type {HTMLElement | null} */
    let opener = null;

    // With one image there's nowhere to go.
    for (const button of dialog.querySelectorAll(
      "[data-wf-lightbox-previous], [data-wf-lightbox-next]",
    )) {
      if (button instanceof HTMLElement) button.hidden = total < 2;
    }

    /** Shows image `index` (round past either end). */
    const show = (/** @type {number} */ index) => {
      current = (index + total) % total;
      const item = items[current];
      if (item === undefined) return;
      const thumbnail = item.querySelector("img");
      // The image's own sources (WebP, then JPEG or PNG), as wide as the screen, then the image.
      picture.replaceChildren();
      for (const source of item.querySelectorAll("source")) {
        const copy = source.cloneNode();
        if (copy instanceof HTMLElement) copy.setAttribute("sizes", "100vw");
        picture.append(copy);
      }
      picture.append(image);
      image.srcset = thumbnail?.getAttribute("srcset") ?? "";
      image.sizes = "100vw";
      // The link as written: relative to the page, as the export writes every path.
      image.src = item.getAttribute("href") ?? item.href;
      image.alt = thumbnail?.alt ?? "";
      if (caption !== null) {
        // The image's own caption: its figure's, not one inside a lightbox (3.20).
        caption.textContent =
          item.closest("figure")?.querySelector(":scope > figcaption")?.textContent ?? "";
      }
      if (status !== null) {
        status.textContent = (dialog.dataset.imageOf ?? "{n} of {total}")
          .replace("{n}", String(current + 1))
          .replace("{total}", String(total));
      }
    };

    items.forEach((item, index) => {
      item.addEventListener("click", (event) => {
        // A click with a modifier opens the file in a new tab or window, as a link does.
        if (
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        opener = item;
        show(index);
        if (!dialog.open) dialog.showModal();
      });
    });

    // Closed, the picture is empty again and nothing more loads.
    dialog.addEventListener("close", () => {
      image.removeAttribute("src");
      image.removeAttribute("srcset");
      picture.replaceChildren();
      opener?.focus();
      opener = null;
    });

    // One picture at a time: nothing to go through, so the keys and a swipe stay the page's
    // (#646), rather than showing the same picture again.
    if (!gallery) return;

    dialog.querySelector("[data-wf-lightbox-previous]")?.addEventListener("click", () => {
      show(current - 1);
    });
    dialog.querySelector("[data-wf-lightbox-next]")?.addEventListener("click", () => {
      show(current + 1);
    });
    /** How many images on the one to the right is: one back where text runs from right to left. */
    const right = () => (window.getComputedStyle(dialog).direction === "rtl" ? -1 : 1);
    /** Where each key goes from image `from`. */
    /** @type {Readonly<Record<string, (from: number) => number>>} */
    const KEYS = {
      ArrowLeft: (from) => from - right(),
      ArrowRight: (from) => from + right(),
      Home: () => 0,
      End: () => total - 1,
    };
    // On the document: after a click Safari leaves the focus on the page, not in the dialog.
    document.addEventListener("keydown", (event) => {
      const to = KEYS[event.key];
      if (!dialog.open || to === undefined) return;
      // With a modifier the keys are the browser's or the system's (Alt+Left goes back).
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      show(to(current));
    });

    // A swipe on a touch screen (or a drag with a pen): left for the next image, right for the
    // previous, or the other way round from right to left.
    let start = Number.NaN;
    dialog.addEventListener("pointerdown", (event) => {
      start = event.pointerType === "mouse" ? Number.NaN : event.clientX;
    });
    dialog.addEventListener("pointerup", (event) => {
      const distance = event.clientX - start;
      start = Number.NaN;
      if (Math.abs(distance) >= SWIPE) show(current + (distance < 0 ? right() : -right()));
    });
  };

  /** The image links in `root`, as anchors. */
  const linksIn = (/** @type {ParentNode} */ root, /** @type {string} */ selector) =>
    [...root.querySelectorAll(selector)].filter((item) => item instanceof HTMLAnchorElement);

  for (const gallery of document.querySelectorAll("[data-wf-gallery]")) {
    const dialog = gallery.querySelector("dialog[data-wf-lightbox]");
    if (dialog instanceof HTMLDialogElement) {
      lightbox(dialog, linksIn(gallery, "a[data-wf-lightbox-item]"), true);
    }
  }

  // The page's Images that open larger, each alone in the lightbox they share: a click shows its
  // own picture and caption, and nothing goes from one to the next. The mark is on the link itself
  // where there's nothing else round the picture to have it.
  const single = document.querySelector("dialog[data-wf-lightbox-single]");
  if (single instanceof HTMLDialogElement) {
    const links = "[data-wf-enlarge] a[data-wf-lightbox-item], a[data-wf-enlarge]";
    lightbox(single, linksIn(document, links), false);
  }
})();

// The Header's menu on small screens, and the dropdowns in its navigation: each a <details>, which
// opens and closes with its <summary> without the script too (and with a tap on iOS), and which
// screen readers announce as expanded or collapsed. The script adds what <details> doesn't do:
// one dropdown open at a time; a click outside closes them, as does focus moving on past a
// dropdown and choosing a link in the menu; Escape closes the innermost one open around the focus
// (a dropdown before its menu) and gives its <summary> the focus back.
(() => {
  /** @type {HTMLDetailsElement[]} */
  const menus = [...document.querySelectorAll("details[data-wf-menu]")].filter(
    (element) => element instanceof HTMLDetailsElement,
  );
  /** @type {HTMLDetailsElement[]} */
  const dropdowns = [...document.querySelectorAll("details[data-wf-dropdown]")].filter(
    (element) => element instanceof HTMLDetailsElement,
  );

  for (const dropdown of dropdowns) {
    dropdown.addEventListener("toggle", () => {
      if (!dropdown.open) return;
      for (const other of dropdowns) {
        if (other !== dropdown) other.open = false;
      }
    });
    // Tabbing on past its links closes it, so it doesn't stay drawn over the page.
    dropdown.addEventListener("focusout", (event) => {
      if (!(event.relatedTarget instanceof Node && dropdown.contains(event.relatedTarget))) {
        dropdown.open = false;
      }
    });
  }
  for (const menu of menus) {
    menu.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest("a") !== null) {
        menu.open = false;
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // Only while the focus is in one (or nowhere): Escape elsewhere is someone else's.
    const focus = document.activeElement;
    const nowhere = focus === null || focus === document.body;
    // In document order, a dropdown comes after the menu it is in: the last one is innermost.
    const open = [...menus, ...dropdowns]
      .filter((details) => details.open && (nowhere || details.contains(focus)))
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const innermost = open.at(-1);
    if (innermost === undefined) return;
    event.preventDefault();
    innermost.open = false;
    innermost.querySelector("summary")?.focus();
  });

  document.addEventListener("click", (event) => {
    for (const details of [...menus, ...dropdowns]) {
      if (details.open && !(event.target instanceof Node && details.contains(event.target))) {
        details.open = false;
      }
    }
  });
})();

// A link to where the page already is (#2984). A browser tells a page when its #anchor changes, but
// not when the same link is followed again, so what a link shows (a fading Carousel's slide, a tab)
// would stay hidden once the visitor had moved on from it. This says so: `wf-same-link`, on the
// window, which those scripts hear as they do a change of #anchor. An event of its own, as a site's
// own code may listen for the browser's. The click stays the browser's, which scrolls as it does.
(() => {
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || event.defaultPrevented) return;
    // With a modifier, or a target, it opens somewhere else.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (link.target !== "" && link.target !== "_self") return;
    // Whole addresses, as the browser writes them: "#menu" and "about.html#menu" are the same.
    if (link.href === window.location.href) window.dispatchEvent(new Event("wf-same-link"));
  });
})();

// Section in view (5.10, GA10): on a page whose menu links to its own sections, as a one-page site's
// does, the menu shows where the visitor is. The link to the section in view gets
// aria-current="location", which the menu draws as it draws the current page's link, in the row on
// wide screens and in the menu on small ones; a dropdown holding it looks current too.
//
// A section is in view once its top has passed a line just under the header: the page's scroll
// padding, which a sticky Header sets, so it is where a jump from the menu brings that section. At
// the bottom of the page the last section is, even one too short to reach the line. Links to the
// page itself (aria-current="page") are left as they are. Without the script, or without
// IntersectionObserver, nothing is marked.
(() => {
  if (typeof IntersectionObserver !== "function") {
    return;
  }
  /** `url` without its hash, the same however the page's file is named: `/`, `index.html`, `.html`. */
  const pageOf = (/** @type {URL} */ url) => {
    const path = url.pathname.replace(/(?:^|\/)index\.html$/, "/").replace(/\.html$/, "");
    return `${url.origin === "null" ? url.protocol : url.origin}${path}${url.search}`;
  };
  const here = pageOf(new URL(window.location.href));

  /**
   * The menu's links to each section of this page, by section.
   * @type {Map<Element, HTMLAnchorElement[]>}
   */
  const links = new Map();
  for (const link of document.querySelectorAll(".site-header nav a[href*='#']")) {
    if (!(link instanceof HTMLAnchorElement) || link.getAttribute("aria-current") === "page") {
      continue;
    }
    const url = new URL(link.href, window.location.href);
    if (url.hash.length < 2 || pageOf(url) !== here) {
      continue;
    }
    const section = document.getElementById(decodeURIComponent(url.hash.slice(1)));
    if (section === null) {
      continue;
    }
    links.set(section, [...(links.get(section) ?? []), link]);
  }
  if (links.size === 0) {
    return;
  }
  const sections = [...links.keys()].sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );

  /**
   * The sections across the line under the header, as the observer last said.
   * @type {Set<Element>}
   */
  const crossing = new Set();
  /**
   * The section marked now, if any.
   * @type {Element | undefined}
   */
  let marked;
  const mark = (/** @type {Element | undefined} */ section) => {
    if (section === marked) {
      return;
    }
    for (const link of (marked && links.get(marked)) ?? []) link.removeAttribute("aria-current");
    for (const link of (section && links.get(section)) ?? []) {
      link.setAttribute("aria-current", "location");
    }
    marked = section;
  };
  /** Where the line under the header is, from the top of the window. */
  const lineAt = () =>
    Number.parseFloat(window.getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const update = () => {
    const root = document.documentElement;
    const bottom = window.innerHeight + window.scrollY >= root.scrollHeight - 2;
    if (bottom && window.scrollY > 0) {
      mark(sections.at(-1));
      return;
    }
    // The last of them in the page's order: a short section inside a taller one is the nearer.
    const across = sections.filter((section) => crossing.has(section));
    if (across.length === 0) {
      // Measured too, when the observer has said none is: Safari's (WebKit's) doesn't always tell of
      // a section a jump from the menu brings to the line, as it does of one scrolled to.
      const line = lineAt();
      for (const section of sections) {
        const { top, bottom } = section.getBoundingClientRect();
        if (top <= line + 1 && bottom > line) across.push(section);
      }
    }
    if (across.length > 0) {
      mark(across.at(-1));
    } else if (sections[0] !== undefined && sections[0].getBoundingClientRect().top > lineAt()) {
      // Above the first section (the page's top), nothing is in view yet.
      mark(undefined);
    }
  };

  /** @type {IntersectionObserver | undefined} */
  let observer;
  const watch = () => {
    observer?.disconnect();
    crossing.clear();
    // A band two pixels tall from the line, rounded down: the sections across it. A jump from the
    // menu brings a section's top to the line, which a Header with a picture in it can put between
    // two pixels; the page then scrolls to a whole one, so a band a pixel tall at the rounded line
    // could miss it (Safari).
    const line = Math.floor(lineAt());
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) crossing.add(entry.target);
          else crossing.delete(entry.target);
        }
        update();
      },
      { rootMargin: `-${line}px 0px -${Math.max(0, window.innerHeight - line - 2)}px 0px` },
    );
    for (const section of sections) observer.observe(section);
  };
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("hashchange", update);
  window.addEventListener("resize", watch);
  // A sticky header that shrinks moves the line (sticky.js sets the scroll padding).
  const header = document.querySelector(".site-header");
  if (header !== null && typeof ResizeObserver === "function") {
    new ResizeObserver(() => watch()).observe(header);
  }
  watch();
})();

// Sticky header (F-DS-6): once the page has scrolled 80 px, the header gets data-scrolled, which
// its scroll style shows (shrink, a solid background, a shadow). Anchor targets aren't hidden under
// it: the page's scroll padding follows the header's height as it changes. Without the script the
// header is simply sticky, and its own class gives the page a fixed scroll padding.
(() => {
  const THRESHOLD = 80;
  for (const header of document.querySelectorAll("[data-wf-sticky]")) {
    if (!(header instanceof HTMLElement)) {
      continue;
    }
    const root = document.documentElement;
    const scrolled = () => {
      header.toggleAttribute("data-scrolled", window.scrollY > THRESHOLD);
    };
    const pad = () => {
      root.style.scrollPaddingTop = `${header.offsetHeight}px`;
    };
    window.addEventListener("scroll", scrolled, { passive: true });
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(pad).observe(header);
    }
    scrolled();
    pad();
  }
})();

// Tabs (2.11, WCAG 2.1 AA). Without the script every panel shows in turn under its label as a
// heading. The script follows WAI-ARIA's tabs pattern: a list of tabs made from the panels'
// labels (copies of the tabs' template button, so they're styled), one panel shown at a time.
// One tab is in the Tab order; Left and Right move between tabs (round past either end, and the way
// they point where text runs from right to left), Home and End to the first and last, and the tab
// moved to is shown at once. Each panel is labelled by its
// tab, and its own heading is hidden, as the tab says it.
//
// What's in a panel not shown can still be reached: a panel not chosen is hidden "until found",
// so the browser's find-in-page (where it supports it) shows it and its tab is chosen, and a link
// to something in it (the page opened at #anchor, or a menu link) chooses its tab and scrolls to
// it, however often it's followed (same-link.js).
(() => {
  /** The page's #anchor, decoded: as it is when it isn't encoded right ("#100%"). */
  const hashId = () => {
    const hash = window.location.hash.slice(1);
    try {
      return decodeURIComponent(hash);
    } catch {
      return hash;
    }
  };

  /** Makes `tabs` a tab list with its panels. */
  const setUp = (/** @type {Element} */ tabs) => {
    const list = tabs.querySelector(":scope > [data-wf-tabs-list]");
    const template = tabs.querySelector(":scope > template[data-wf-tab-button]");
    if (!(list instanceof HTMLElement) || !(template instanceof HTMLTemplateElement)) return;
    // This tabs' own panels, not those of tabs inside one.
    const panels = /** @type {HTMLElement[]} */ (
      [...tabs.querySelectorAll("[data-wf-tab]")].filter(
        (panel) => panel instanceof HTMLElement && panel.closest("[data-wf-tabs]") === tabs,
      )
    );
    const model = template.content.firstElementChild;
    if (panels.length === 0 || !(model instanceof HTMLElement)) return;

    const buttons = panels.map((panel, index) => {
      const heading = panel.querySelector(":scope > [data-wf-tab-label]");
      const button = /** @type {HTMLElement} */ (model.cloneNode(true));
      button.textContent = heading?.textContent?.trim() || String(index + 1);
      if (panel.id === "") panel.id = `wf-tab-${index}`;
      button.id = `${panel.id}-tab`;
      button.setAttribute("aria-controls", panel.id);
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", button.id);
      // A panel without anything to focus in it can be reached from its tab.
      panel.tabIndex = 0;
      if (heading instanceof HTMLElement) heading.hidden = true;
      list.append(button);
      return button;
    });

    /** Shows panel `index`, its tab selected and the one in the Tab order. */
    const select = (/** @type {number} */ index, /** @type {boolean} */ focus) => {
      buttons.forEach((button, each) => {
        const selected = each === index;
        button.setAttribute("aria-selected", String(selected));
        button.tabIndex = selected ? 0 : -1;
        button.classList.toggle("tab-active", selected);
        const panel = panels[each];
        if (panel === undefined) return;
        // Browsers without "until-found" hide it as they would any hidden element.
        if (selected) panel.removeAttribute("hidden");
        else panel.setAttribute("hidden", "until-found");
      });
      if (focus) buttons[index]?.focus();
    };

    buttons.forEach((button, index) => {
      button.addEventListener("click", () => select(index, false));
    });
    // Found by find-in-page in a panel not chosen: its tab is chosen as the browser shows it.
    panels.forEach((panel, index) => {
      panel.addEventListener("beforematch", () => select(index, false));
    });
    /** Chooses the tab of the panel holding the page's #anchor, if one does, and scrolls to it. */
    const followHash = () => {
      const id = hashId();
      const target = id === "" ? null : document.getElementById(id);
      const index = target === null ? -1 : panels.findIndex((panel) => panel.contains(target));
      if (target === null || index < 0) return;
      select(index, false);
      target.scrollIntoView();
    };
    window.addEventListener("hashchange", followHash);
    window.addEventListener("wf-same-link", followHash);
    /** How many tabs on the one to the right is: one back where text runs from right to left. */
    const right = () => (window.getComputedStyle(list).direction === "rtl" ? -1 : 1);
    /** Where each key goes from tab `from`. */
    /** @type {Readonly<Record<string, (from: number) => number>>} */
    const KEYS = {
      ArrowLeft: (from) => (from - right() + buttons.length) % buttons.length,
      ArrowRight: (from) => (from + right() + buttons.length) % buttons.length,
      Home: () => 0,
      End: () => buttons.length - 1,
    };
    list.addEventListener("keydown", (event) => {
      const to = KEYS[event.key];
      const from = buttons.indexOf(/** @type {HTMLElement} */ (event.target));
      if (to === undefined || from < 0) return;
      // With a modifier the keys are the browser's or the system's (Alt+Left goes back).
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      select(to(from), true);
    });

    list.hidden = false;
    select(0, false);
    followHash();
  };

  for (const tabs of document.querySelectorAll("[data-wf-tabs]")) {
    // One Tabs that goes wrong leaves the others working, every panel shown as without the script.
    try {
      setUp(tabs);
    } catch {}
  }
})();

