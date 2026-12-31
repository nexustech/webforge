import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { UNASKED_TOAST_DURATION_MS } from "../editor/undo-toasts.js";

/**
 * Says the link chosen isn't in the text, as the text changed, or went, meanwhile (#3104), for
 * `duration`.
 */
export function tellLinkNotSaved(duration = UNASKED_TOAST_DURATION_MS): void {
  toast(t("link.textChanged"), { duration });
}
