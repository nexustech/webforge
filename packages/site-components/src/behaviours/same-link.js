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
