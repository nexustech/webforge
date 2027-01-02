import { finishTyping } from "@webforge/editor-ui";
import type { StoreApi } from "zustand/vanilla";
import type { WindowSaved } from "../../shared/ipc/project.js";
import { reportFailure } from "../log.js";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";
import type { Autosave } from "./autosave.js";
import { windowSaved } from "./window-saved.js";

type TriggerTarget = Pick<Window, "addEventListener" | "removeEventListener">;

/** What {@link installSaveTriggers} listens to, and what it calls. */
export type SaveTriggerDeps = {
  /** Where the triggers listen: the window in the app, a fake in tests. */
  readonly target: TriggerTarget;
  readonly autosave: Autosave;
  readonly ui: Pick<StoreApi<{ readonly pageId: string }>, "getState" | "subscribe">;
  /** The main process's save requests (`app.onFlushRequest`). */
  readonly onFlushRequest: (save: (leaving: boolean) => Promise<WindowSaved>) => () => void;
  /** Whether the app's document (or a frame in it, like the canvas) has focus. */
  readonly hasFocus?: () => boolean;
  /** Settles once the canvas's held rich text has reached the document (#2430). */
  readonly beforeSave: () => Promise<void>;
  /** What a change to the theme waits for before it's made: Version History's version (4.6). */
  readonly siteWide: SavingFirst;
};

/** Whether a change waits for its version, and what runs once it has been made. */
export type SavingFirst = Pick<SiteWideConfirm, "savingFirst" | "afterChange">;

/**
 * Saves at the moments P2 names besides the timer: when the app loses focus, when another page is
 * shown, and when the main process asks (the window is closing, or Ctrl/Cmd+S was pressed, which
 * main sees even inside the canvas iframe). Returns a function that removes every trigger.
 *
 * When main asks, each field holding something typed is set first, as Enter would (#3261), and
 * then `beforeSave` runs: the canvas sends the rich text its editor still holds
 * back, which closing the window would otherwise lose (#2430). If it fails, the save goes ahead, and
 * the answer is that not everything is saved (#3018). What was typed while a save ran is saved too
 * before it answers.
 * The other triggers do neither: losing focus sets a field and sends that text already (the Puck
 * patch's blur), and the timer's save would take half a name.
 */
export function installSaveTriggers({
  target,
  autosave,
  ui,
  onFlushRequest,
  hasFocus = () => document.hasFocus(),
  beforeSave,
  siteWide,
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
  /**
   * Sets what's typed in the fields, and waits for a change that saves a version first, as the
   * theme's do: whether anything changed. That version asks for a save of its own meanwhile, which
   * sets nothing and waits for nothing, or the two would wait for each other. `leaving`, it's never
   * the version that asks, and a change made just before is waited for too.
   */
  const finishFields = async (leaving: boolean): Promise<boolean> => {
    if (!leaving && siteWide.savingFirst()) return false;
    const changed = finishTyping({ leaving });
    await new Promise<void>((made) => siteWide.afterChange(made));
    return changed;
  };
  const stopFlushRequests = onFlushRequest(async (leaving) => {
    let textSent = true;
    let typedSince = false;
    await finishFields(leaving);
    do {
      await beforeSave().catch((error: unknown) => {
        textSent = false;
        // said: onFlushRequest() answers "not-saved", and main asks the person what to do.
        reportFailure("autosave.sendHeldText", error);
      });
      await autosave.flush();
      typedSince = await finishFields(leaving);
    } while (!removed && textSent && (typedSince || stillToSave()));
    // Last: a field just set in a dialog's form is a change of that dialog's.
    return windowSaved(
      textSent && autosave.status.getState().status === "saved" ? "saved" : "not-saved",
    );
  });
  return () => {
    removed = true;
    clearTimeout(blurCheck);
    target.removeEventListener("blur", onBlur);
    unsubscribePage();
    stopFlushRequests();
  };
}
