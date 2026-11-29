import type { MediaId, MediaMeta } from "@webforge/model";
import { MAX_PREPARED_THUMBNAILS, type MediaApi } from "../../shared/ipc/media.js";
import { siteSession } from "../storage/site-session.js";

/** The mark the canvas makes when it first shows the site with its CSS (`applySiteStyles`). */
export const CANVAS_STYLED_MARK = "webforge:canvas-styled";

/** How long the thumbnails wait for the window to be idle once the canvas has drawn the site. */
const IDLE_TIMEOUT_MS = 5_000;

/**
 * The hashes of the site's images whose thumbnails to make: the newest first (the last added), no
 * hash twice, and no more than main keeps.
 */
export function thumbnailOrder(media: Readonly<Record<MediaId, MediaMeta>>): string[] {
  const hashes = Object.values(media)
    .filter((item) => item.kind === "image")
    .map((item) => item.hash)
    .reverse();
  return [...new Set(hashes)].slice(0, MAX_PREPARED_THUMBNAILS);
}

/** When the window's timeline has a mark, and when it's idle: the browser's, or a test's. */
export type ThumbnailTiming = {
  /** Calls `then` once the timeline has `mark`, at once if it has; returns how to stop waiting. */
  readonly afterMark: (mark: string, then: () => void) => () => void;
  /** Calls `work` once the window is idle; returns how to stop waiting. */
  readonly whenIdle: (work: () => void) => () => void;
};

const browserTiming: ThumbnailTiming = {
  afterMark(mark, then) {
    if (performance.getEntriesByName(mark, "mark").length > 0) {
      then();
      return () => undefined;
    }
    const observer = new PerformanceObserver((entries) => {
      if (entries.getEntriesByName(mark, "mark").length === 0) return;
      observer.disconnect();
      then();
    });
    observer.observe({ type: "mark" });
    return () => observer.disconnect();
  },
  whenIdle(work) {
    const handle = requestIdleCallback(work, { timeout: IDLE_TIMEOUT_MS });
    return () => cancelIdleCallback(handle);
  },
};

/** Whether this window has asked for its site's thumbnails: once per window, as it's per opening. */
let asked = false;

/**
 * Has main make the site's thumbnails in the background (#1682) once the canvas has first drawn
 * the site with its CSS and the window is idle, so the opening doesn't wait for them, and Media,
 * the image fields and Site Settings' pickers find them made. Asks once per window: another site
 * opening reloads it. Returns how to stop waiting, for an editor unmounted first.
 */
export function prepareThumbnailsOnceDrawn(
  media: () => Readonly<Record<MediaId, MediaMeta>>,
  api: Pick<MediaApi, "prepareThumbnails">,
  timing: ThumbnailTiming = browserTiming,
): () => void {
  if (asked) return () => undefined;
  let stopIdle: () => void = () => undefined;
  const stopMark = timing.afterMark(CANVAS_STYLED_MARK, () => {
    stopIdle = timing.whenIdle(() => {
      if (asked) return;
      asked = true;
      const hashes = thumbnailOrder(media());
      if (hashes.length > 0) {
        // Nothing to say if it fails: the thumbnails are then made as they're asked for.
        api.prepareThumbnails(siteSession(), hashes).catch(() => undefined);
      }
    });
  });
  return () => {
    stopMark();
    stopIdle();
  };
}

/** Forgets that this window asked, for a test. */
export function resetThumbnailsAskedForTest(): void {
  asked = false;
}
