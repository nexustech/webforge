import { t } from "@webforge/i18n";
import type { AppApi } from "../../shared/ipc/app.js";
import { openThroughMain } from "../call-main.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { CommandRegistry } from "../shell/commands.js";

/**
 * Registers Help → Open Crash Reports Folder (F-SITE-7): reports stay on the user's computer, and
 * this is how they find one to share with support if they choose to. Returns the unregister.
 */
export function registerCrashReportsCommand(
  registry: CommandRegistry,
  app: Pick<AppApi, "openCrashReports">,
): () => void {
  return registry.register({
    id: COMMAND_IDS.openCrashReports,
    label: t("storage.command.openCrashReports"),
    menu: "help",
    run: async () => {
      await openThroughMain(() => app.openCrashReports(), {
        context: "app.openCrashReports",
        failed: t("diagnostics.status.folder-failed"),
      });
    },
  });
}
