import { type ProjectEvent, projectEvents } from "../../shared/ipc/project.js";
import { createOpenQueue } from "../open-queue.js";
import type { RecentSites } from "../recent-sites.js";

/**
 * How long the site's picture may take: the renderer's answer (`ANSWER_TIMEOUT_MS`, 2 s), then the
 * home page's build and drawing off screen (#2129). A hung renderer never answers, and the switch
 * goes on; a picture still drawing then is given up. Its build stops, so it holds no later
 * drawing behind it, but one already being drawn in its window finishes first, within page
 * capture's own time limits.
 */
const CAPTURE_TIMEOUT_MS = 5_000;

/** Options of {@link createSiteSwitch}. */
export type SiteSwitchOptions = {
  /** The open site's file, if any. */
  readonly currentPath: () => string | undefined;
  /** Asks the renderer to save its last changes (`app:flush`). */
  readonly requestFlush: () => Promise<void>;
  /**
   * A JPEG of the site's home page (`site-picture.ts`), or `undefined` if there's none; `signal`
   * is aborted once the switch has stopped waiting for it.
   */
  readonly capture: (signal: AbortSignal) => Promise<Uint8Array | undefined>;
  readonly recent: Pick<RecentSites, "saveThumbnail">;
  readonly captureTimeoutMs?: number;
  /**
   * Tells the editor's window of an open's progress (#1745, #1788): only the project's events.
   * Does nothing when there's no window.
   */
  readonly tellWindow?: (event: ProjectEvent) => void;
};

/**
 * What happens to the open site before another replaces it or the window closes (1.8): the
 * renderer saves its last changes, then its home page is pictured for the start screen's Recent
 * list (#1175). A failed or hung capture never stops the switch.
 */
export function createSiteSwitch(options: SiteSwitchOptions) {
  const timeoutMs = options.captureTimeoutMs ?? CAPTURE_TIMEOUT_MS;
  const captureInTime = async (): Promise<Uint8Array | undefined> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const givenUp = new AbortController();
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => {
        givenUp.abort();
        resolve(undefined);
      }, timeoutMs);
    });
    try {
      return await Promise.race([options.capture(givenUp.signal), late]);
    } finally {
      clearTimeout(timer);
    }
  };
  /** Saves the open site and captures its thumbnail; does nothing without an open site. */
  const leaveSite = async (): Promise<void> => {
    const path = options.currentPath();
    if (path === undefined) {
      return;
    }
    await options.requestFlush();
    try {
      const jpeg = await captureInTime();
      if (jpeg !== undefined) {
        await options.recent.saveThumbnail(path, jpeg);
      }
    } catch {
      // The thumbnail is a nicety; the Recent list shows the site without one.
    }
  };
  return {
    leaveSite,
    /**
     * What every switch of site in main takes (#1778): the open site saved first, and one queue,
     * so a site handed over, the renderer's opens and a version's open as a new site never open
     * over each other; and what tells the window a file is chosen, or that main asks again (#1788).
     */
    switches: {
      beforeSwitch: leaveSite,
      queue: createOpenQueue(),
      chosen: () => options.tellWindow?.(projectEvents.chosen),
      asking: () => options.tellWindow?.(projectEvents.asking),
    },
  };
}
