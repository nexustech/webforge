import { isAppUrl } from "./security.js";
import { tellEach } from "./tell-each.js";

/** The parts of a window's `webContents` {@link watchPage} listens to; a fake in tests. */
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

/**
 * What the editor's window tells of its page (#2671, #2682): the features that end work as it goes
 * declare it as their `page` (`AppFeature`), and `createMainWindows` tells each of them.
 */
export type PageEvents = {
  /**
   * The window starts loading the app's page (its first, a reload, a hand-off's), so any page that
   * asked for something is going: not a frame inside it, a change of address within the same page,
   * nor a page that isn't the app's (a stray link to an outside address, another file the app's
   * scheme serves), which `hardenWebContents` stops, leaving the page as it was.
   */
  readonly loading?: () => void;
  /** The window has closed, or its renderer has gone: nothing on its page will answer. */
  readonly gone?: () => void;
};

/**
 * A part of a group of features (a `CallsFeature`, which can't have a `page`) that hears of the
 * editor's page through its group: the group's own `page` tells it (#2682).
 */
export type PagePart = { readonly pageEvents: PageEvents };

/**
 * Hooks the editor's window (#2682): `events` hear of its page going from its first load. The
 * window's maker calls it once, as it makes the window, so no feature watches a window of its own.
 */
export function watchPage(target: PageWindow, events: Required<PageEvents>): void {
  target.webContents.on("did-start-navigation", (details) => {
    if (!details.isMainFrame || details.isSameDocument) return;
    // To the app's own page: the one it shows, as `hardenWebContents` checks it. With none shown
    // (its first load, a renderer gone), any page that loads is a new one.
    const shown = target.webContents.getURL();
    if (shown === "" || isAppUrl(details.url, shown)) events.loading();
  });
  target.webContents.on("destroyed", events.gone);
  target.webContents.on("render-process-gone", events.gone);
}

/** Tells `listeners` of the page's `event`: one that throws is logged, and the rest still hear. */
export function tellPage(listeners: readonly PageEvents[], event: keyof PageEvents): void {
  tellEach(listeners, event, `Webforge could not act on the editor's page: ${event}`);
}
