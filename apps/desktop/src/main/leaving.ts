import type { BrowserWindow } from "electron";
import type { AppLifecycle } from "./app-lifecycle.js";
import type { AppElectron } from "./app-parts.js";
import { createPublishStage } from "./publish/publish-stage.js";
import { createLeavingQuestion } from "./unsaved-question.js";

/**
 * What the app asks before the open site closes (#3018, #3178, #3233), and whether a publish is at a
 * stage where it should. macOS shutting down quits the app as the person would, and a box would stop
 * the shutdown, so its question learns of that here; Windows asks each window (`flush-on-close.ts`).
 */
export function leavingParts(
  { app, dialog, powerMonitor }: Pick<AppElectron, "app" | "dialog" | "powerMonitor">,
  lifecycle: AppLifecycle<BrowserWindow>,
  siteName: () => string | undefined,
) {
  const publishStage = createPublishStage();
  const question = createLeavingQuestion({
    lifecycle,
    dialog,
    siteName,
    publishing: publishStage.now,
  });
  // `powerMonitor` can't be used before then.
  void app.whenReady().then(() => powerMonitor.on("shutdown", () => question.systemEnding()));
  return { publishStage, question };
}
