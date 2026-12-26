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
