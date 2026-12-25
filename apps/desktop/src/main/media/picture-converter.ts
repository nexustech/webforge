import type { ImageConversion } from "@webforge/model";
import type { PictureFailure } from "../../shared/picture-view-protocol.js";
import { createPictureView, type PictureView, type PictureViewDeps } from "./picture-view.js";

/** How long the window stays open with nothing to do: an import's next picture finds it open. */
const IDLE_MS = 5_000;

/** What came of making a picture usable: its bytes, why there are none, or it was stopped. */
export type ConvertedPicture =
  | { readonly status: "made"; readonly data: Uint8Array<ArrayBuffer> }
  | { readonly status: "failed"; readonly reason: PictureFailure }
  | { readonly status: "canceled" };

/** What the converter is made with. */
export type PictureConverterDeps = PictureViewDeps & {
  /** Whether a window may open now: not once Webforge is quitting, or has no editor window. */
  readonly mayStart: () => boolean;
};

/** Makes added pictures usable; see {@link createPictureConverter}. */
export type PictureConverter = {
  /** Makes `picture` as `to` says, once those before it are done. Never rejects. */
  convert(
    picture: Uint8Array,
    to: ImageConversion,
    signal?: AbortSignal,
  ): Promise<ConvertedPicture>;
  /** Stops every picture, under way or waiting, and closes the window. */
  close(): void;
};

/**
 * Makes pictures usable as they're added to Media (#2861), one at a time, in a hidden window opened
 * for the first and closed once there have been none for {@link IDLE_MS}, which gives its memory
 * back (up to 1.3 GB for a 200-megapixel photo). A window that goes, or can't open, is tried once
 * more afresh; a picture that takes too long isn't. Stopping one closes the window, so it stops at
 * once whatever Chromium is doing.
 */
export function createPictureConverter(deps: PictureConverterDeps): PictureConverter {
  let view: PictureView | undefined;
  let resting: ReturnType<typeof setTimeout> | undefined;
  /** The picture before, whose end the next waits for. */
  let before: Promise<unknown> = Promise.resolve();
  /** Aborted as the converter closes, then a new one: it stops the pictures there were by then. */
  let open = new AbortController();

  const endView = () => {
    clearTimeout(resting);
    view?.end();
    view = undefined;
  };

  /** `picture` in the window, opened if need be. */
  const attempt = async (picture: Uint8Array, to: ImageConversion) => {
    if (view === undefined || view.ended()) {
      if (!deps.mayStart()) return undefined;
      view = createPictureView(deps);
    }
    return view.make(picture, to);
  };

  const run = async (
    picture: Uint8Array,
    to: ImageConversion,
    stop: AbortSignal,
  ): Promise<ConvertedPicture> => {
    if (stop.aborted) return { status: "canceled" };
    clearTimeout(resting);
    stop.addEventListener("abort", endView, { once: true });
    try {
      for (const again of [true, false]) {
        const outcome = await attempt(picture, to);
        if (stop.aborted) return { status: "canceled" };
        if (outcome === undefined) break;
        if (outcome.status !== "lost") return outcome;
        if (outcome.timedOut || !again) break;
      }
      return { status: "failed", reason: "not-converted" };
    } finally {
      stop.removeEventListener("abort", endView);
      resting = setTimeout(endView, IDLE_MS);
    }
  };

  return {
    convert(picture, to, signal) {
      const stop = signal === undefined ? open.signal : AbortSignal.any([open.signal, signal]);
      const turn = before.then(() => run(picture, to, stop));
      before = turn;
      // One still waiting for its turn is stopped at once too.
      return new Promise((resolve, reject) => {
        const canceled = () => resolve({ status: "canceled" });
        if (stop.aborted) canceled();
        stop.addEventListener("abort", canceled, { once: true });
        turn.finally(() => stop.removeEventListener("abort", canceled)).then(resolve, reject);
      });
    },
    close() {
      open.abort();
      open = new AbortController();
      endView();
    },
  };
}
