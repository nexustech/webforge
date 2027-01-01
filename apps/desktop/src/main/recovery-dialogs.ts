import { basename } from "node:path";
import { t } from "@webforge/i18n/main";
import { BrowserWindow, dialog, type OpenDialogOptions, shell } from "electron";
import { messageBox } from "./message-box.js";
import { type RecoveryDialogs, recoveryMessage } from "./recovery.js";
import { PROJECT_EXTENSION } from "./site/site-paths.js";

// Electron wiring only: the flow lives in recovery.ts and is unit-tested; E2E tests replace the
// dialog functions, so they are looked up on the module at call time.

/** The native dialogs of one opening's recovery (1.7, #3164). */
export function recoveryDialogs(): RecoveryDialogs {
  let noted: BrowserWindow | undefined;
  // Noted once there is one: none may have the focus just after one of the system's windows closes,
  // and the box that comes back after Choose a Backup… would show over nothing (#3208).
  const parent = () => {
    noted ??= BrowserWindow.getFocusedWindow() ?? undefined;
    return noted?.isDestroyed() === true ? undefined : noted;
  };
  return {
    ask: async (question) => {
      const { box, choices } = recoveryMessage(question);
      const response = await messageBox(dialog, parent(), {
        type: "warning",
        ...box,
        noLink: true,
      });
      return choices[response] ?? "cancel";
    },
    chooseBackup: async (folder) => {
      const options: OpenDialogOptions = {
        title: t("storage.recovery.chooseTitle"),
        defaultPath: folder,
        filters: [{ name: t("site.fileType"), extensions: [PROJECT_EXTENSION.slice(1)] }],
        properties: ["openFile"],
      };
      const over = parent();
      const result = await (over === undefined
        ? dialog.showOpenDialog(options)
        : dialog.showOpenDialog(over, options));
      return result.canceled ? undefined : result.filePaths[0];
    },
    notPutBack: async (path) => {
      const response = await messageBox(dialog, parent(), {
        type: "warning",
        message: t("storage.recovery.notPutBack.message"),
        detail: t("storage.recovery.notPutBack.detail", { file: basename(path) }),
        buttons: [t("storage.recovery.notPutBack.showInFolder"), t("ui.close")],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (response === 0) shell.showItemInFolder(path);
    },
  };
}
