// Strips that move by themselves: a Logos section's Strip and Scrolling text (#2093, #1573).
// Without the script, for a visitor who prefers less motion, and on paper, a strip stands still with
// everything it holds in view, on as many lines as that takes. The script makes it one line that
// runs sideways for good, with no gap and no jump: it adds copies of the first things in it after
// the last, only as many as cover the strip once, and moves the lot by the width of one set.
// - The copies are for the eye alone: hidden from screen readers, their links out of the Tab order,
//   with no id. A click on a copy's link still works.
// - A button stops it and starts it again (WCAG 2.2.2). It also waits while the mouse is over it,
//   while the keyboard is on a link in it, which it brings into view, and while it's off the screen.
//   Each is a reason of its own: it moves only with none.
// - Forwards is the way a line is read from: to the left, or to the right in a language read from
//   right to left. A strip of words goes by its own words (`dir="auto"`); logos have none, so they
//   go by the page's language.
// It's measured again when its width changes, or that of what's in it (a turned phone, larger text, a
// font or the stylesheet that loads late), and keeps its place.
(() => {
  /** The most things copied. Where they can't cover the strip, all of them stand further apart. */
  const MOST = 40;
  /** How near the strip's edge the thing the keyboard is on may be, in px: room for its focus ring. */
  const ROOM = 8;
  /** How near the screen a strip starts to move and load its pictures. */
  const NEAR = "200px 0px";
  /** The languages read from right to left, and the scripts that say so for any language. */
  const READ_FROM_RIGHT =
    /^(?:ar|arc|ckb|dv|fa|he|iw|ks|nqo|ps|sd|syr|ug|ur|yi)(?:-|$)|-(?:adlm|arab|hebr|nkoo|rohg|syrc|thaa)(?:-|$)/i;
  /** A script that is read from left to right, whatever its language is in: Kurdish in Latin. */
  const READ_FROM_LEFT = /-(?:cyrl|deva|latn)(?:-|$)/i;

  /** How wide `element` is, whatever moves or scales it as it comes in. */
  const widthOf = (/** @type {Element} */ element) =>
    Number.parseFloat(getComputedStyle(element).width) || 0;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  for (const root of document.querySelectorAll("[data-wf-strip]")) {
    const view = root.querySelector("[data-wf-strip-window]");
    const track = view?.firstElementChild;
    const set = track?.firstElementChild;
    const play = root.querySelector("[data-wf-strip-play]");
    if (
      !(root instanceof HTMLElement) ||
      !(view instanceof HTMLElement) ||
      !(track instanceof HTMLElement) ||
      !(set instanceof HTMLElement) ||
      !(play instanceof HTMLElement)
    ) {
      continue;
    }
    const items = [...set.children];
    // One logo over and over would look like a mistake: it stands still.
    if (items.length < (Number(root.dataset.least) || 1)) {
      root.toggleAttribute("data-still", true);
      continue;
    }

    /** @type {Animation | undefined} */
    let move;
    /** @type {HTMLElement | undefined} */
    let copies;
    /** How long one set takes to go by, in ms. */
    let duration = 0;
    /** How wide one set is, and the way it goes: 1 where the line starts at the right, else -1. */
    let across = 0;
    let way = -1;
    /** Whether it starts a set along and comes back: against the way its line is laid. */
    let returns = false;
    /** How far along the set it is, from 0 to 1. Kept while it's measured again. */
    let along = 0;
    /** The widths it was last measured at. */
    let measured = "";

    let stopped = false;
    let hovered = false;
    let focused = false;
    let near = false;
    const update = () => {
      root.toggleAttribute("data-playing", !stopped);
      play.setAttribute(
        "aria-label",
        (stopped ? play.dataset.labelStart : play.dataset.labelStop) ?? "",
      );
      if (stopped || hovered || focused || !near) move?.pause();
      else move?.play();
    };

    /** Loads the pictures in it now: one off its edge would otherwise slide in blank. */
    const loadPictures = () => {
      for (const image of track.querySelectorAll("img")) image.loading = "eager";
    };

    /** How far along the set it is now. */
    const alongNow = () => {
      if (move === undefined || duration === 0) return along;
      const part = (Number(move.currentTime) % duration) / duration;
      return returns ? 1 - part : part;
    };

    /** Puts it `to` along the set. Never quite at the end, which is the start of the next round. */
    const putAlong = (/** @type {number} */ to) => {
      if (move !== undefined)
        move.currentTime = Math.min(returns ? 1 - to : to, 0.99999) * duration;
    };

    /** Brings `element` whole into the strip, to its middle, if it isn't. */
    const bringIn = (/** @type {Element} */ element) => {
      const edges = view.getBoundingClientRect();
      const its = element.getBoundingClientRect();
      if (its.left - ROOM >= edges.left && its.right + ROOM <= edges.right) return;
      const by = (edges.left + edges.right - its.left - its.right) / 2;
      putAlong(Math.min(1, Math.max(0, alongNow() + (way * by) / across)));
    };

    /** Whether it's to go to the right. */
    const goesRight = () => {
      const { lang } = document.documentElement;
      const fromRight =
        getComputedStyle(view).direction === "rtl" ||
        (!view.hasAttribute("dir") && READ_FROM_RIGHT.test(lang) && !READ_FROM_LEFT.test(lang));
      return fromRight !== (root.dataset.direction === "backwards");
    };

    /** Back to standing still, as without the script. */
    const clear = () => {
      along = alongNow();
      move?.cancel();
      move = undefined;
      copies?.remove();
      copies = undefined;
      root.style.removeProperty("--wf-strip-gap");
    };

    const widths = () => `${widthOf(view)} ${widthOf(set)}`;

    /** Measures it, adds the copies it needs and sets it moving; still for reduced motion. */
    const lay = () => {
      clear();
      root.toggleAttribute("data-ready", !reduced.matches);
      if (reduced.matches) return;
      const room = widthOf(view);
      across = widthOf(set);
      // Hidden on this screen size, or with nothing to show: measured again once it has a width.
      if (room === 0 || across === 0) {
        measured = widths();
        return;
      }

      const own = items.map(widthOf);
      const gap = (across - own.reduce((sum, width) => sum + width, 0)) / items.length;
      let covered = 0;
      let count = 0;
      while (covered < room && count < MOST) {
        covered += (own[count % items.length] ?? 0) + gap;
        count += 1;
      }
      if (covered < room) {
        // What a pixel more between them adds to the set, as a phrase has its symbol's space too.
        const apart = Number.parseFloat(getComputedStyle(set).columnGap) || 0;
        root.style.setProperty("--wf-strip-gap", `${apart + 1}px`);
        const more = ((widthOf(set) - across) / items.length) * count;
        const wider = more > 0 ? (room - covered) / more : 0;
        root.style.setProperty("--wf-strip-gap", `${apart + wider}px`);
        across = widthOf(set);
      }

      copies = /** @type {HTMLElement} */ (set.cloneNode(false));
      copies.removeAttribute("id");
      copies.setAttribute("aria-hidden", "true");
      copies.toggleAttribute("data-wf-strip-copies", true);
      for (let index = 0; index < count; index += 1) {
        const copy = items[index % items.length]?.cloneNode(true);
        if (!(copy instanceof Element)) continue;
        for (const each of [copy, ...copy.querySelectorAll("*")]) {
          each.removeAttribute("id");
          if (each.matches("a, button")) each.setAttribute("tabindex", "-1");
        }
        copies.append(copy);
      }
      track.append(copies);
      if (near) loadPictures();

      way = getComputedStyle(view).direction === "rtl" ? 1 : -1;
      returns = goesRight() !== (way === 1);
      const frames = [{ transform: "none" }, { transform: `translateX(${way * across}px)` }];
      duration = (across / (Number(root.dataset.speed) || 40)) * 1000;
      move = track.animate(returns ? frames.reverse() : frames, {
        duration,
        iterations: Number.POSITIVE_INFINITY,
      });
      putAlong(along);
      measured = widths();
      update();
      const { activeElement } = document;
      if (focused && activeElement !== null && set.contains(activeElement)) bringIn(activeElement);
    };

    play.addEventListener("click", () => {
      stopped = !stopped;
      // Started from its button, it moves though the mouse rests on it, or it would seem not to.
      if (!stopped) {
        hovered = false;
        focused = false;
      }
      update();
    });
    // A finger's tap is no hover: nothing would end it.
    view.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      hovered = true;
      update();
    });
    view.addEventListener("pointerleave", () => {
      hovered = false;
      update();
    });
    view.addEventListener("focusin", (event) => {
      const { target } = event;
      if (!(target instanceof Element) || !set.contains(target)) return;
      // The keyboard's focus, not a click's.
      if (!target.matches(":focus-visible")) return;
      focused = true;
      update();
      bringIn(target);
    });
    view.addEventListener("focusout", () => {
      focused = false;
      update();
    });

    new IntersectionObserver(
      (entries) => {
        near = entries.at(-1)?.isIntersecting ?? near;
        if (near) loadPictures();
        update();
      },
      { rootMargin: NEAR },
    ).observe(view);
    const resized = new ResizeObserver(() => {
      if (move === undefined && reduced.matches) return;
      if (widths() !== measured) lay();
    });
    resized.observe(view);
    for (const item of items) resized.observe(item);
    reduced.addEventListener("change", lay);
    lay();
  }
})();
