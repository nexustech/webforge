/**
 * The script the preview server adds to every page it serves (3.2), as a classic script, as the
 * site's own are (X1). It listens to the server's events:
 * - `values`: the theme's values changed alone (a colour, a size); they go in a style element
 *   of their own, after the stylesheet, which they win over: nothing to download;
 * - `css`: the stylesheet changed alone; the new one is loaded beside the old, which goes once the
 *   new one has loaded, with any values taken in place, so nothing flashes unstyled;
 * - `reload`: pages changed; this one reloads if it is among them, or if everything did;
 * - `show`: the editor shows another page; this one goes there;
 * - `stopped`: the site can't be built until the person fixes something, so any page asked for says
 *   so (#2859): this one is kept as it is, still following;
 * - `works`: it can again; a page kept goes on.
 *
 * While the tab is hidden or the preview stopped, a reload or a move waits: the last place shown,
 * or else a reload. It reads its base path from its own tag, as the server wrote it, and the
 * version the page was served at, which it sends with its page when it connects: a page behind what
 * is built is told then what it missed (#2521), a move to another page too, unless the person came
 * to this one by Back or Forward (#2531). It names its tab too, so the server knows a browser just
 * opened from one that was open (#2859).
 */
export const LIVE_RELOAD_SCRIPT = `(function () {
  "use strict";
  var script = document.currentScript;
  var base = script && script.getAttribute("data-base");
  if (!base || !window.EventSource) return;
  var here = decodeURIComponent(location.pathname.slice(base.length));
  if (here === "" || here.charAt(here.length - 1) === "/") here += "index.html";
  // What's still to do: the page to go to, or this one to reload.
  var next = null;
  var again = false;
  var stopped = false;
  function go() {
    if (document.hidden || stopped) return;
    if (next !== null) location.href = base + next;
    else if (again) location.reload();
    next = null;
    again = false;
  }
  document.addEventListener("visibilitychange", go);
  // The tab's own name, kept as long as the tab is; none where the browser keeps nothing.
  var tab = "";
  try {
    tab = window.sessionStorage.getItem("webforge-preview-tab") || "";
    if (tab === "") {
      tab = Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
      window.sessionStorage.setItem("webforge-preview-tab", tab);
    }
  } catch (error) {
    tab = "";
  }
  function valuesStyle() {
    return document.querySelector("style[data-wf-values]");
  }
  function swap(link, href) {
    var next = link.cloneNode(false);
    next.href = href;
    next.addEventListener("load", function () {
      if (link.parentNode) link.parentNode.removeChild(link);
      var values = valuesStyle();
      if (values && values.parentNode) values.parentNode.removeChild(values);
    });
    link.parentNode.insertBefore(next, link.nextSibling);
  }
  // The stream's address keeps the version the page was served at. After a css or values
  // swap that version is behind the stylesheet, so if the stream drops and comes back by itself,
  // the page is sent the stylesheet again: a swap, never a reload (#2521).
  var version = script.getAttribute("data-version") || "0";
  var visit = window.performance && performance.getEntriesByType("navigation")[0];
  var events = new EventSource(
    base + "__webforge/events?page=" + encodeURIComponent(here) + "&v=" + encodeURIComponent(version) +
      (visit && visit.type === "back_forward" ? "&back=1" : "") +
      (tab === "" ? "" : "&tab=" + encodeURIComponent(tab))
  );
  // Back can bring a page as it was left, its script never run again: it's asked for afresh, so
  // it's up to date, and known to be where the person chose to go (#2531).
  window.addEventListener("pageshow", function (event) {
    if (!event.persisted) return;
    events.close();
    location.reload();
  });
  events.addEventListener("values", function (event) {
    var style = valuesStyle();
    if (!style) {
      style = document.createElement("style");
      style.setAttribute("data-wf-values", "");
      document.head.appendChild(style);
    }
    style.textContent = JSON.parse(event.data).css;
  });
  events.addEventListener("css", function (event) {
    var wanted = base + JSON.parse(event.data).href;
    var links = document.querySelectorAll('link[rel="stylesheet"]');
    for (var at = 0; at < links.length; at++) {
      var url = new URL(links[at].getAttribute("href"), location.href);
      if (url.pathname === wanted) {
        url.search = "?v=" + Date.now();
        swap(links[at], url.href);
      }
    }
  });
  events.addEventListener("reload", function (event) {
    var data = JSON.parse(event.data);
    if (data.all || data.pages.indexOf(here) !== -1) {
      again = true;
      go();
    }
  });
  events.addEventListener("show", function (event) {
    var page = JSON.parse(event.data).page;
    next = page === here ? null : page;
    go();
  });
  events.addEventListener("stopped", function () {
    stopped = true;
  });
  events.addEventListener("works", function () {
    stopped = false;
    go();
  });
})();
`;
