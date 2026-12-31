import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { UpdateStatus, UpdatesApi } from "../../shared/ipc/updates.js";
import { reportFailure } from "../log.js";

/** One notice at a time, however often it's said. */
const TOAST_ID = "update-ready";
/** Long enough to read a sentence, then it goes: nothing waits on it. */
const SHOWN_MS = 10_000;

/**
 * The quiet notice that Webforge's update has downloaded (0.5a): "{appName} 1.2.0 is ready: it
 * installs when you close {appName}." Nothing to click, as nothing needs doing. Shown for
 * `shownMs`: the app's 10 s, or as long as a story needs it (#2057).
 */
export function showUpdateReady(version: string, shownMs = SHOWN_MS): void {
  toast.info(t("updates.ready", { version }), { id: TOAST_ID, duration: shownMs });
}

/**
 * Calls `show` with the version of an update that has downloaded, once per version, from each
 * status it's given.
 */
export function updateReadyNotices(
  show: (version: string) => void,
): (status: UpdateStatus) => void {
  let told: string | undefined;
  return (status) => {
    if (status.state !== "downloaded" || status.version === undefined) return;
    if (status.version === told) return;
    told = status.version;
    show(status.version);
  };
}

/**
 * Shows the notice once Webforge's update has downloaded (0.5a): at once, if main already has one,
 * and whenever main says one has. The editor's window and the start screen each watch, as either
 * may be what's open. Returns how to stop.
 */
export function watchUpdates(
  updates: Pick<UpdatesApi, "status" | "onStatus">,
  show: (version: string) => void = showUpdateReady,
): () => void {
  const notice = updateReadyNotices(show);
  const stop = updates.onStatus(notice);
  void updates
    .status()
    .then(notice)
    // silent: only the notice of an update that is ready; it comes with the next one.
    .catch((error: unknown) => reportFailure("updates.status", error));
  return stop;
}
