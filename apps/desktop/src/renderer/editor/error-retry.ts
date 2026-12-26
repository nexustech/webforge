import type { EditorSession } from "./editor-session.js";

/** The shortest wait between a try that failed and the next, for a change that isn't tried at once. */
export const MIN_WAIT_MS = 500;
/**
 * How long a part must stay up before a try has worked, in steps the window has to be free to take:
 * time it's busy drawing counts as one. A part that still fails takes the message away and brings
 * it back: the canvas draws its frame first and the page's elements after, and a panel can fail in
 * an effect, which React runs in a task of its own once the panel shows.
 */
const SETTLE_STEP_MS = 100;
const SETTLE_STEPS = { canvas: 10, panel: 2 } as const;

/**
 * When a part of the editor that failed to draw is tried again (#2841, #2870): what its message
 * (`RetryingBoundary`) follows while it shows. A part that's fine follows nothing.
 */
export type ErrorRetry = {
  /**
   * The message shows: calls `retry` when what's drawn may have been mended, until the returned
   * function is called. A try takes the message away, and one that fails brings back another.
   */
  follow(retry: () => void): () => void;
  /** The person pressed the message's button: a try too. */
  pressed(): void;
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
  /** Forgets the try under way if its message stays away: it worked, and the next failure is new. */
  let settling: ReturnType<typeof setTimeout> | undefined;
  const settle = (steps: number) => {
    if (steps === 0) began = null;
    else settling = setTimeout(() => settle(steps - 1), SETTLE_STEP_MS);
  };

  return {
    follow(retry) {
      clearTimeout(settling);
      if (began !== null) {
        failed = performance.now();
        wait = Math.max(MIN_WAIT_MS, failed - began);
        began = null;
      }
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
        settle(SETTLE_STEPS[part]);
      };
    },
    pressed() {
      began = performance.now();
    },
  };
}
