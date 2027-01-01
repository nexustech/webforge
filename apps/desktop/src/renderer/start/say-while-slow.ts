import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import type { ProjectApi } from "../../shared/ipc/project.js";
import { workingNotice } from "../editor/working-notice.js";

/** Main's word that a file is chosen in its dialog, and that it's asking about unsaved changes. */
export type MainAsks = Pick<ProjectApi, "onChosen" | "onAskingUnsaved">;

/**
 * Runs `work`, main's on the open site, and says `message` in a notice once it has gone on for a
 * while (UI rules 9.2, #3162): never while the person is at a dialog of main's, which the notice
 * would sit under. `asksFirst`: main shows a Save dialog before it starts, so the wait counts from
 * the file chosen there.
 */
export async function sayWhileSlow<T>(
  work: () => Promise<T>,
  message: string,
  main: MainAsks,
  { asksFirst = false }: { readonly asksFirst?: boolean } = {},
): Promise<T> {
  let done: (() => void) | undefined;
  const hide = () => {
    done?.();
    done = undefined;
  };
  const start = () => {
    hide();
    done = workingNotice(message, { after: LOADING_DELAY_MS });
  };
  const stops = [main.onChosen(start), main.onAskingUnsaved(hide)];
  if (!asksFirst) start();
  try {
    return await work();
  } finally {
    for (const stop of stops) stop();
    hide();
  }
}
