import type { StoreApi } from "zustand/vanilla";
import { reportFailure } from "../log.js";
import type { Autosave } from "./autosave.js";

/** Where the triggers listen; the window in the app, a fake in tests. */
type TriggerTarget = Pick<Window, "addEventListener" | "removeEventListener">;

/** What {@link installSaveTriggers} listens to, and what it calls. */
export type SaveTriggerDeps = {
  /** Where the triggers listen: the window in the app, a fake in tests. */
  readonly target: TriggerTarget;
  readonly autosave: Autosave;
  readonly ui: Pick<StoreApi<{ readonly pageId: string }>, "getState" | "subscribe">;
  /** The main process's save requests (`app.onFlushRequest`). */
  readonly onFlushRequest: (save: () => Promise<void>) => () => void;
  /** Whether the app's document (or a frame in it, like the canvas) has focus. */
  readonly hasFocus?: () => boolean;
  /** Settles once the canvas's held rich text has reached the document (#2430). */
  readonly beforeSave: () => Promise<void>;
};

/**
 * Saves at the moments P2 names besides the timer: when the app loses focus, when another page is
 * shown, and when the main process asks (the window is closing, or Ctrl/Cmd+S was pressed, which
 * main sees even inside the canvas iframe). Returns a function that removes every trigger.
 *
 * When main asks, `beforeSave` runs first: the canvas sends the rich text its editor still holds
 * back, which closing the window would otherwise lose (#2430). If it fails, the save goes ahead.
 * Losing focus sends that text already, and a page change ends the editor's typing.
 */
export function installSaveTriggers({
  target,
  autosave,
  ui,
  onFlushRequest,
  hasFocus = () => document.hasFocus(),
  beforeSave,
}: SaveTriggerDeps): () => void {
  const flush = () => void autosave.flush();
  let blurCheck: ReturnType<typeof setTimeout> | undefined;
  // The window also blurs when focus moves into the canvas iframe; that is still editing. Once the
  // focus has settled, save only if it really left the app.
  const onBlur = () => {
    clearTimeout(blurCheck);
    blurCheck = setTimeout(() => {
      if (!hasFocus()) flush();
    }, 0);
  };
  target.addEventListener("blur", onBlur);
  const unsubscribePage = ui.subscribe((next, previous) => {
    if (next.pageId !== previous.pageId) flush();
  });
  const stopFlushRequests = onFlushRequest(async () => {
    await beforeSave().catch((error: unknown) => reportFailure("autosave.sendHeldText", error));
    await autosave.flush();
  });
  return () => {
    clearTimeout(blurCheck);
    target.removeEventListener("blur", onBlur);
    unsubscribePage();
    stopFlushRequests();
  };
}
