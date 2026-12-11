import { t } from "@webforge/i18n";
import { createElement } from "react";
import { registerCommandDialog } from "./command-dialog.js";
import { COMMAND_IDS } from "./command-ids.js";
import { type LicencesApi, LicencesDialog } from "./LicencesDialog.js";

/**
 * Help › Open-Source Licences: its command and {@link LicencesDialog}, which About {appName} opens
 * too. The window's shell registers it (#2007).
 */
export function registerLicences(
  ctx: Parameters<typeof registerCommandDialog>[0],
  licences: LicencesApi,
): () => void {
  return registerCommandDialog(ctx, {
    id: "licences",
    command: { id: COMMAND_IDS.licences, label: t("command.licences"), menu: "help" },
    render: ({ open, close }) =>
      createElement(LicencesDialog, {
        open,
        onOpenChange: (next) => {
          if (!next) close();
        },
        licences,
      }),
  });
}
