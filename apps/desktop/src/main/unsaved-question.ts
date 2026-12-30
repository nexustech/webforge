import { t } from "@webforge/i18n/main";
import type { BrowserWindow, Dialog } from "electron";
import type { AppLifecycle } from "./app-lifecycle.js";
import { messageBox } from "./message-box.js";

/** What the person chose: to stay with the open site, or to leave it without its last changes. */
export type UnsavedChoice = "stay" | "leave";

/** What the question works with; injectable for tests. */
export type UnsavedQuestionDeps = {
  readonly lifecycle: Pick<AppLifecycle<BrowserWindow>, "focusMainWindow">;
  readonly dialog: Pick<Dialog, "showMessageBox">;
  /**
   * The open site's file name, which the question says is about to close. Not the site's name: main
   * has only the one it was made with, from before it was renamed.
   */
  readonly siteFile: () => string | undefined;
};

/**
 * "Your latest changes aren't saved. Close anyway?" (#3018; product owner, 27 Dec 2026): asked
 * before the window closes, or its site closes or gives way to another, once the last save has
 * failed. The system's own box, as it has to show over any dialog the editor has open; the window
 * comes to the front first, so the box is never behind another program or on a minimised window.
 *
 * Only one is ever open: a close, or a switch of site, that comes to ask while it's up takes its
 * answer. A second switch waits its turn instead (`open-queue.ts`), and Keep Working drops it.
 */
export function createUnsavedQuestion(deps: UnsavedQuestionDeps): () => Promise<UnsavedChoice> {
  const ask = async (): Promise<UnsavedChoice> => {
    const options = {
      type: "warning" as const,
      message: t("site.unsaved.question"),
      detail: t("site.unsaved.detail", { site: deps.siteFile() ?? t("site.untitledName") }),
      buttons: [t("site.unsaved.keep"), t("site.unsaved.close")],
      // Esc and the box's X keep the changes too.
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    };
    const response = await messageBox(deps.dialog, deps.lifecycle.focusMainWindow(), options);
    return response === 1 ? "leave" : "stay";
  };
  let asking: Promise<UnsavedChoice> | undefined;
  return () => {
    asking ??= ask().finally(() => {
      asking = undefined;
    });
    return asking;
  };
}
