import type { EditorSession } from "./editor-session.js";

/** The shortest wait between a try that failed and the next, for a change that isn't tried at once. */
export const MIN_WAIT_MS = 500;
/**
 * How long the canvas must stay up, in steps the window has to be free to take, before a try has
 * worked: its frame comes first and the page's elements after, so a page that still fails takes the
 * message away and brings it back. Time the window is busy drawing counts as one step.
 */
const SETTLE_STEP_MS = 100;
const SETTLE_STEPS = 10;

/**
 * When a part of the editor that failed to draw is tried again (#2841, #2870): what its message
 * (`RetryingError`) follows while it shows. A part that's fine follows nothing.
 */
export type ErrorRetry = {
  /** Calls `retry` when what's drawn may have been mended, until the returned function is called. */
  follow(retry: () => void): () => void;
  /** The person pressed the message's button: a try too. */
  pressed(): void;
  /** The message was drawn: a try that was under way has failed. */
  shown(): void;
};

/**
 * One part's {@link ErrorRetry}, by what changes in `session`; it outlives each message, as it
 * keeps when the last try failed.
 *
 * Another page, and an Undo, a Redo or a jump in Undo History, are tried at once. Any other change
 * to the document, and for a panel another element or device view, is tried at once too, but not
 * while the last failed try is recent: then once changes have stopped for a while. That's
 * {@link MIN_WAIT_MS}, or as long as that try took when it took longer. So typing over a broken
 * page is two tries for a burst, never one for each key, each of which would hold the person up.
 */
export function createErrorRetry(
  session: Pick<EditorSession, "history" | "ui">,
  part: "canvas" | "panel",
): ErrorRetry {
  const { history, ui } = session;
  /** When the try under way began. */
  let began: number | null = null;
  /** When the last try failed, and how long to wait from then. */
  let failed = Number.NEGATIVE_INFINITY;
  let wait = MIN_WAIT_MS;
  /** Forgets the try under way once the canvas has stayed up: the next failure is a new one. */
  let settling: ReturnType<typeof setTimeout> | undefined;
  const settle = (steps: number) => {
    if (steps === 0) began = null;
    else settling = setTimeout(() => settle(steps - 1), SETTLE_STEP_MS);
  };

  return {
    follow(retry) {
      clearTimeout(settling);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stopWaiting = () => {
        clearTimeout(timer);
        timer = undefined;
      };
      const tryNow = () => {
        stopWaiting();
        // One is about to be drawn, with this change too.
        if (began !== null) return;
        began = performance.now();
        retry();
      };
      const trySoon = () => {
        if (timer === undefined && performance.now() - failed >= wait) {
          tryNow();
          return;
        }
        stopWaiting();
        timer = setTimeout(tryNow, wait);
      };
      const stops = [
        history.document.subscribe(trySoon),
        // Told straight after the document. Only a move through the history changes where it is and
        // keeps its list of steps: each other change makes another list.
        history.state.subscribe((state, previous) => {
          if (state.entries === previous.entries && state.cursor !== previous.cursor) tryNow();
        }),
        ui.subscribe((state, previous) => {
          if (state.pageId !== previous.pageId) tryNow();
          else if (part === "panel") trySoon();
        }),
      ];
      return () => {
        stopWaiting();
        for (const stop of stops) stop();
        // The message has gone. A panel is drawn in one go, so it's up.
        if (part === "panel") began = null;
        else if (began !== null) settle(SETTLE_STEPS);
      };
    },
    pressed() {
      began = performance.now();
    },
    shown() {
      if (began === null) return;
      const took = performance.now() - began;
      began = null;
      failed = performance.now();
      wait = Math.max(MIN_WAIT_MS, took);
    },
  };
}
