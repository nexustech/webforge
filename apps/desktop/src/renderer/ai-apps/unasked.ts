import { t } from "@webforge/i18n";
import type { McpApi, McpStatus } from "../../shared/ipc/mcp.js";
import { reportFailure } from "../log.js";
import { siteSession } from "../storage/index.js";

/**
 * Ticks or unticks *Work without asking on this site* for paired app `app` (UA-9), as AI apps' box
 * and an AI app's question both do, for the opening this window was loaded for (R6). Answers the
 * status it changed to; or, when nothing changed, says so with `notify` and answers `undefined`.
 */
export async function setUnasked(
  mcp: Pick<McpApi, "setUnasked">,
  app: { readonly id: string; readonly name: string },
  on: boolean,
  notify: (message: string) => void,
): Promise<McpStatus | undefined> {
  const notSaved = () => notify(t("aiApps.unasked.failed", { name: app.name }));
  try {
    const next = await mcp.setUnasked(siteSession(), app.id, on);
    if ("status" in next) {
      notSaved();
      return undefined;
    }
    return next;
  } catch (error) {
    // said: aiApps.unasked.failed
    reportFailure("aiApps.unasked", error);
    notSaved();
    return undefined;
  }
}
