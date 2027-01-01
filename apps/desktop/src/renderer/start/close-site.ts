import { reason, t } from "@webforge/i18n";
import { callMain } from "../call-main.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import { type MainAsks, sayWhileSlow } from "./say-while-slow.js";

/**
 * File › Close Site (#1016): main saves the site's last changes and keeps its canvas for the
 * Recent list, as before another site opens, then closes it, and the window starts over on the
 * start screen. Off while it runs; a failure is a toast, with the site still open. If the changes
 * can't be saved main asks first (#3018).
 */
export function registerCloseSiteCommand(
  registry: CommandRegistry,
  close: () => Promise<"closed" | "kept">,
  main: MainAsks,
  restart: () => void,
): () => void {
  const run = async () => {
    registry.update(COMMAND_IDS.closeSite, availability(reason("site.close.closing")));
    const closed = await callMain(() => sayWhileSlow(close, t("site.close.working"), main), {
      context: "site.close",
      failed: t("site.closeFailed"),
    });
    // Not closed, or kept open by the person as its changes aren't saved (#3018): they chose it, so
    // nothing more is said.
    if (closed !== "closed") {
      registry.update(COMMAND_IDS.closeSite, { enabled: true });
      return;
    }
    restart();
  };
  return registry.register({
    id: COMMAND_IDS.closeSite,
    label: t("command.closeSite"),
    menu: "file",
    run,
  });
}
