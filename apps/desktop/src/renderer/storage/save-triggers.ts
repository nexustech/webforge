import type { StoreApi } from "zustand/vanilla";
import type { SaveAnswer } from "../../shared/ipc/project.js";
import { reportFailure } from "../log.js";
import type { Autosave } from "./autosave.js";

type TriggerTarget = Pick<Window, "addEventListener" | "removeEventListener">;

/** What {@link installSaveTriggers} listens to, and what it calls. */
export type SaveTriggerDeps = {
  /** Where the triggers listen: the window in the app, a fake in tests. */
  readonly target: TriggerTarget;
  readonly autosave: Autosave;
  readonly ui: Pick<StoreApi<{ readonly pageId: string }>, "getState" | "subscribe">;
  /** The main process's save requests (`app.onFlushRequest`). */
  readonly onFlushRequest: (save: () => Promise<SaveAnswer>) => () => void;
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
 * back, which closing the window would otherwise lose (#2430). If it fails, the save goes ahead, and
 * the answer is that not everything is saved (#3018). What was typed while a save ran is saved too
 * before it answers.
 * The other triggers don't wait for it: losing focus sends that text already (the Puck patch's
 * blur). A page change doesn't wait for it either.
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
  // Once removed, with the autosave stopped too: a save asked for before then would never end.
  let removed = false;
  /** Edited meanwhile, or another flush is already saving that edit: how it ends isn't known yet. */
  const stillToSave = () => {
    const { status } = autosave.status.getState();
    return status === "unsaved" || status === "saving";
  };
  const stopFlushRequests = onFlushRequest(async () => {
    let textSent = true;
    do {
      await beforeSave().catch((error: unknown) => {
        textSent = false;
        // said: onFlushRequest() answers "not-saved", and main asks the person what to do.
        reportFailure("autosave.sendHeldText", error);
      });
      await autosave.flush();
    } while (!removed && textSent && stillToSave());
    return textSent && autosave.status.getState().status === "saved" ? "saved" : "not-saved";
  });
  return () => {
    removed = true;
    clearTimeout(blurCheck);
    target.removeEventListener("blur", onBlur);
    unsubscribePage();
    stopFlushRequests();
  };
}
