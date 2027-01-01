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
//   go by the site's language (`data-from-right`).
// It's measured again when its width changes, or that of what's in it (a turned phone, larger text, a
// font or the stylesheet that loads late), and keeps its place.
(() => {
  /** The most things copied. Where they can't cover the strip, all of them stand further apart. */
  const MOST = 40;
  /** How near the strip's edge the thing the keyboard is on may be, in px: room for its focus ring. */
  const ROOM = 8;
  /** How near the screen a strip starts to move and load its pictures. */
  const NEAR = "200px 0px";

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
    if (items.length < Number(root.dataset.least)) {
      root.toggleAttribute("data-still", true);
      continue;
    }

    /** @type {Animation | undefined} */
    let move;
    /** @type {HTMLElement | undefined} */
    let copies;
    /** How long one set takes to go by, in ms. */
    let duration = 0;
    /** How wide the strip and one set of what's in it were, when last measured. */
    let room = 0;
    let across = 0;
    /** How wide a strip the copies cover. 0 where everything stands further apart to cover it. */
    let covered = 0;
    /** The way its line is laid out from its start: 1 where that's at the right, else -1. */
    let way = -1;
    /** Whether it starts a set along and comes back: against the way its line is laid. */
    let returns = false;
    /** How far along the set it is, from 0 to 1. Kept while it's measured again. */
    let along = 0;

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

    /** How far along the set it is now. */
    const alongNow = () => {
      if (move === undefined) return along;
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

    /** Back to standing still, as without the script. */
    const clear = () => {
      along = alongNow();
      move?.cancel();
      move = undefined;
      copies?.remove();
      copies = undefined;
      root.style.removeProperty("--wf-strip-gap");
    };

    /** Measures it, adds the copies it needs and sets it moving; still for reduced motion. */
    const lay = () => {
      clear();
      root.toggleAttribute("data-ready", !reduced.matches);
      if (reduced.matches) return;
      room = widthOf(view);
      across = widthOf(set);
      covered = 0;
      // Hidden on this screen size, or with nothing to show: measured again once it has a width.
      if (room === 0 || across === 0) return;
      way = getComputedStyle(view).direction === "rtl" ? 1 : -1;
      // Logos in a language read from the right are still laid out from the left.
      const against = way === -1 && root.hasAttribute("data-from-right");
      returns = against !== (root.dataset.direction === "backwards");

      const own = items.map(widthOf);
      const gap = (across - own.reduce((sum, width) => sum + width, 0)) / items.length;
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
        covered = 0;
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

      const frames = [{ transform: "none" }, { transform: `translateX(${way * across}px)` }];
      duration = (across / Number(root.dataset.speed)) * 1000;
      move = track.animate(returns ? frames.reverse() : frames, {
        duration,
        iterations: Number.POSITIVE_INFINITY,
      });
      putAlong(along);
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
        if (near) {
          // All of them now: one off the strip's edge would otherwise slide in blank.
          for (const image of track.querySelectorAll("img")) image.loading = "eager";
        }
        update();
      },
      { rootMargin: NEAR },
    ).observe(view);
    const resized = new ResizeObserver(() => {
      const wide = widthOf(view);
      // As it was, or still covered by the copies there are.
      if (widthOf(set) === across && (wide === room || (wide > 0 && wide <= covered))) return;
      lay();
    });
    resized.observe(view);
    resized.observe(set);
    reduced.addEventListener("change", lay);
    lay();
  }
})();
