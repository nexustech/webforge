import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { callMain } from "../call-main.js";

/** Puts text on the clipboard, through main. */
export type CopyText = (text: string) => Promise<unknown>;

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
        void callMain(() => copyText(suggestion).then(() => true), {
          context: "assistant.copySuggestion",
          failed: t("assistant.rewrite.copyFailed"),
        }).then((copied) => {
          if (copied !== true) return;
          toast.dismiss(notice);
          toast.success(t("assistant.rewrite.copied"));
        });
      },
    },
  });
}
