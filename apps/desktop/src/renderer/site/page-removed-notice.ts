import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { UNASKED_TOAST_DURATION_MS } from "../editor/undo-toasts.js";

/**
 * Says Page Settings closed, as its page, called `page`, was removed while it was open (#3126), for
 * `duration`. With something `typed`, it says that wasn't saved, and stays until it's closed: it's
 * the only word about it.
 */
export function tellPageRemoved(
  page: string,
  typed: boolean,
  duration = UNASKED_TOAST_DURATION_MS,
): void {
  if (typed) toast(t("pageSettings.pageRemovedTyped", { page }), UNTIL_CLOSED);
  else toast(t("pageSettings.pageRemoved", { page }), { duration });
}
