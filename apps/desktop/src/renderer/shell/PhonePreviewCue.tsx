import { Button, useEditorLevel } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { CastIcon } from "lucide-react";
import { useCommand, useCommandRegistry } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { TAG_BUTTON, TitleBarTag } from "./TitleBarTag.js";
import { TITLE_BAR_FOLDS } from "./title-bar-folds.js";

/**
 * The title bar's cue while a phone can open the preview (3.2): for as long as Stop Phone Preview
 * is registered, which the preview does while its listener on the local network is on. Nothing
 * otherwise. A {@link TitleBarTag} that folds before anything else in the bar does (#1438):
 * - in a wide title bar, "Phone preview on" with **Stop**;
 * - in a narrower one, the phone's icon with a dot, which opens Preview on Your Phone for the
 *   preview as it is, its address and Stop (Show Phone Preview…). Its name says it's on.
 *
 * Its tooltip says who can see the preview: what to know before stopping it.
 */
export function PhonePreviewCue() {
  const registry = useCommandRegistry();
  const stop = useCommand(COMMAND_IDS.stopPhonePreview);
  const show = useCommand(COMMAND_IDS.showPhonePreview);
  const { phoneCue } = TITLE_BAR_FOLDS[useEditorLevel()];
  if (stop === undefined) return null;
  return (
    // One status for both forms: what it says, as it appears, is the form shown's words.
    <div role="status" className="flex shrink-0">
      <TitleBarTag
        fold={phoneCue}
        description={t("preview.phone.onDescription")}
        wideClassName="h-8 gap-1.5 pr-0.5 pl-2"
        wide={(describedBy) => (
          <>
            <CastIcon aria-hidden className="size-3.5" />
            <span>{t("preview.phone.on")}</span>
            <Button
              // Its least, 24 px (L4, #1454): the small button's height.
              size="sm"
              variant="secondary"
              aria-label={stop.label}
              aria-describedby={describedBy}
              onClick={() => void registry.run(stop.id)}
            >
              {t("preview.phone.stop")}
            </Button>
          </>
        )}
        folded={
          show === undefined
            ? undefined
            : (describedBy) => (
                <Button
                  variant="ghost"
                  // An icon button's size, the least a target may be (L4, #1454).
                  size="icon"
                  className={`relative ${TAG_BUTTON}`}
                  tooltip={t("preview.phone.onDescription")}
                  aria-describedby={describedBy}
                  aria-haspopup="dialog"
                  onClick={() => void registry.run(show.id)}
                >
                  <CastIcon aria-hidden className="size-3.5" />
                  {/* Its name, and what the status says as it appears (an aria-label isn't read
                      there). */}
                  <span className="sr-only">{t("preview.phone.on")}</span>
                  {/* On: a dot, as a recording light is. */}
                  <span
                    aria-hidden
                    className="absolute top-1 right-1 size-1.5 rounded-full bg-success"
                  />
                </Button>
              )
        }
      />
    </div>
  );
}
