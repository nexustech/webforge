import { isAppUrl } from "./security.js";

/** The parts of a window's `webContents` a {@link pageWatcher} listens to; a fake in tests. */
export type PageWindow = {
  readonly webContents: {
    /** The page the window shows now: the editor's once loaded, `""` with none. */
    getURL(): string;
    /**
     * Calls `listener` as the window starts loading a page: a reload, or the next site's. It may
     * be called for a page that isn't the app's before `hardenWebContents` stops it (S7).
     */
    on(
      event: "did-start-navigation",
      listener: (details: {
        readonly url: string;
        readonly isMainFrame: boolean;
        readonly isSameDocument: boolean;
      }) => void,
    ): unknown;
    /** Calls `listener` once the window has closed, or its renderer has gone (5.34). */
    on(event: "destroyed" | "render-process-gone", listener: () => void): unknown;
  };
};

/** What a {@link pageWatcher} is told of the window's page. */
export type PageListeners = {
  /**
   * The window starts loading the app's page again (a reload, a hand-off's), so the page that
   * asked is going: not a frame inside it, a change of address within the same page, nor a page
   * that isn't the app's (a stray link to an outside address, another file the app's scheme
   * serves), which `hardenWebContents` stops, leaving the page as it was.
   */
  readonly loading?: () => void;
  /** The window has closed, or its renderer has gone: nothing on its page will answer. */
  readonly gone?: () => void;
};

/**
 * Watches the editor's window for its page going (#2671): what waits on the page, or runs for it,
 * ends then. AI apps' requests (#663), a brief shown to the person (4.12a) and the assistant's
 * drafts and replies each use one. The returned `watch` hooks a window's `webContents` the first
 * time it's given that window, and never again: each `pageWatcher` keeps its own set of the
 * windows it watches, so one feature's watching never stands in for another's. Only the events
 * `listeners` has are listened to.
 */
export function pageWatcher(listeners: PageListeners): (target: PageWindow | undefined) => void {
  const watched = new WeakSet<object>();
  return (target) => {
    if (target === undefined || watched.has(target.webContents)) return;
    watched.add(target.webContents);
    const { loading, gone } = listeners;
    if (loading !== undefined) {
      target.webContents.on("did-start-navigation", (details) => {
        if (!details.isMainFrame || details.isSameDocument) return;
        // To the app's own page: the one it shows, as `hardenWebContents` checks it. With none
        // shown (a renderer gone), any page that loads is a new one.
        const shown = target.webContents.getURL();
        if (shown === "" || isAppUrl(details.url, shown)) loading();
      });
    }
    if (gone !== undefined) {
      target.webContents.on("destroyed", gone);
      target.webContents.on("render-process-gone", gone);
    }
  };
}
