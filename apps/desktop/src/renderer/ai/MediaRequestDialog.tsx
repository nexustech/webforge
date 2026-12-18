import { ConfirmDialog } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { MediaAsk } from "./media-request.js";

/** `text` with its line breaks and runs of spaces made one space. */
const oneLine = (text: string) => text.replace(/\s+/g, " ");

/**
 * An AI app's request for pictures or files (4.12b, AIB-7): who asks and why, in the app's own
 * words, quoted. **Add Files…** opens Webforge's own Add files dialog, where the person chooses
 * what to add, if anything; **Not Now** adds nothing.
 */
export function MediaRequestDialog({
  open,
  asked,
  onAnswer,
}: {
  readonly open: boolean;
  /** The question shown, or last shown while the dialog closes. */
  readonly asked: MediaAsk | null;
  readonly onAnswer: (addFiles: boolean) => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={t("ai.media.title", { app: asked?.app ?? "" })}
      // The app's words, on one line however it broke them, so they can't pose as a paragraph of
      // ours; a long web address in them wraps anywhere (ConfirmDialog).
      description={t("ai.media.description", { reason: oneLine(asked?.reason ?? "") })}
      confirm={t("ai.media.addFiles")}
      cancel={t("ai.media.notNow")}
      onConfirm={() => onAnswer(true)}
      onCancel={() => onAnswer(false)}
    />
  );
}
