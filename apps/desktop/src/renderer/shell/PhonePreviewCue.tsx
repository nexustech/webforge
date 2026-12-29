import { t } from "@webforge/i18n";
import { CastIcon } from "lucide-react";
import { useCommand, useCommandRegistry } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { OnTag } from "./OnTag.js";

/**
 * The title bar's cue while a phone can open the preview (3.2): for as long as Stop Phone Preview
 * is registered, which the preview does while its listener on the local network is on. Nothing
 * otherwise. The phone's icon with a dot, named "Phone preview on" (#1438), which opens Preview on
 * Your Phone for the preview as it is, with its address and Stop (Show Phone Preview…). Stop is in
 * File too. Its tooltip says who can see the preview.
 */
export function PhonePreviewCue() {
  const registry = useCommandRegistry();
  const stop = useCommand(COMMAND_IDS.stopPhonePreview);
  const show = useCommand(COMMAND_IDS.showPhonePreview);
  if (stop === undefined || show === undefined) return null;
  return (
    <div role="status" className="flex shrink-0">
      <OnTag
        name={t("preview.phone.on")}
        description={t("preview.phone.onDescription")}
        icon={<CastIcon aria-hidden className="size-3.5" />}
        aria-haspopup="dialog"
        onClick={() => void registry.run(show.id)}
      >
        {/* On: a dot, as a recording light is. */}
        <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-success" />
      </OnTag>
    </div>
  );
}
