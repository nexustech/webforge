import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type CopyText, copyThroughMain } from "../call-main.js";

/**
 * Says `suggestion` isn't in the text, as the text changed, or went, while it was read (#3104). The
 * notice is the only place left that has the suggestion, so it stays until it's closed or copied.
 */
export function tellNotUsed(suggestion: string, copyText: CopyText): void {
  const notice = toast(t("assistant.rewrite.textChanged"), {
    duration: Number.POSITIVE_INFINITY,
    closeButton: true,
    action: {
      label: t("assistant.rewrite.copy"),
      onClick: (event) => {
        // Not closed by the click: one that couldn't be copied can be tried again.
        event.preventDefault();
        void copyThroughMain(() => copyText(suggestion), {
          context: "assistant.copySuggestion",
          copied: t("assistant.rewrite.copied"),
          failed: t("assistant.rewrite.copyFailed"),
        }).then((copied) => {
          if (copied) toast.dismiss(notice);
        });
      },
    },
  });
}
