import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createElement } from "react";
import { reportFailure } from "../log.js";
import { registerCommandDialog } from "../shell/command-dialog.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import type { ShellArea } from "../shell/shell-context.js";
import { AiAppsDialog } from "./AiAppsDialog.js";

/**
 * AI apps (F-AI-1, 4.9): File → AI apps… and the palette open its dialog, drawn in the window,
 * where AI apps are let in or not, paired and removed. Each acts at once, so it isn't a section of
 * Settings, which saves on Save.
 */
export const aiAppsArea: ShellArea = {
  id: "aiApps",
  register: ({ api, commands, windowDialogs, siteOpen }) => {
    const request = createDialogRequest();
    // Until it's removed: an area registered again (StrictMode, a story drawn again) says it once.
    let current = true;
    // The address moved since AI apps was last open (S27), or the list of apps was lost (#3165):
    // said as the window starts, until seen.
    void api.mcp
      .status()
      .then((status) => {
        if (!current || !(status.moved || status.lost)) return;
        toast(t(status.lost ? "aiApps.lostToast" : "aiApps.movedToast"), {
          action: { label: t("aiApps.command"), onClick: () => request.open() },
        });
      })
      // silent: only a notice of what AI Apps says itself; it reads it again, and says so there.
      .catch((error: unknown) => reportFailure("aiApps.status", error));
    const removeDialog = registerCommandDialog(
      { commands, windowDialogs },
      {
        id: "aiApps",
        command: { id: COMMAND_IDS.aiApps, label: t("aiApps.command"), menu: "file" },
        request,
        render: ({ open, close }) =>
          createElement(AiAppsDialog, {
            open,
            mcp: api.mcp,
            copyText: (text) => api.clipboard.copyText(text),
            notify: (message) => toast.error(message),
            onClose: close,
            // With a site open, as in the editor, an app can work without asking on it (5.35).
            siteOpen,
          }),
      },
    );
    return () => {
      current = false;
      removeDialog();
    };
  },
};
