import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  useEditorLevel,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { CodeIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useCommand, useCommandRegistry } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { OnTag } from "./OnTag.js";

/**
 * The control focus goes to once the mark has gone: Design | Content's chosen mode, the nearest
 * control before it in the title bar's second row (#1749).
 */
const MODE_TOGGLE = "[data-slot='tool-row'] [data-slot='toggle-group-item'][data-state='on']";

/**
 * The title bar's mark while Advanced mode is on (UR-9, #1749): an {@link OnTag}, its icon named
 * "Advanced", as a mode is always shown. Pressing it offers **Use Simple Mode** in a menu, so a
 * stray press doesn't change the Edit panel. In Simple mode nothing shows.
 *
 * A status beside it says the mode as it changes, from the mark, the View menu or Settings alike:
 * "Advanced mode on", then "Simple mode on". It's empty in Simple until Advanced has been on.
 */
export function AdvancedModeMark() {
  const level = useEditorLevel();
  const registry = useCommandRegistry();
  const command = useCommand(COMMAND_IDS.editorLevel);
  // Whether Advanced was turned off while the bar was shown, so the status says Simple is on.
  const [seen, setSeen] = useState(level);
  const [turnedOff, setTurnedOff] = useState(false);
  if (seen !== level) {
    setSeen(level);
    setTurnedOff(level === "simple");
  }
  // Use Simple Mode was chosen from the mark's menu, which goes with the mark.
  const chosen = useRef(false);

  const status =
    level === "advanced"
      ? t("shell.advancedMark.on")
      : turnedOff
        ? t("shell.advancedMark.off")
        : "";

  const mark =
    command === undefined || level !== "advanced" ? null : (
      // Not modal, as the title bar's other menus: the editor stays as it is behind it.
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <OnTag
            name={t("shell.advancedMark")}
            description={t("shell.advancedMark.description")}
            icon={<CodeIcon aria-hidden className="size-3.5" />}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          onCloseAutoFocus={(event) => {
            if (!chosen.current) return;
            chosen.current = false;
            // Not back to the mark, which has gone: to its neighbour.
            const toggle = document.querySelector<HTMLElement>(MODE_TOGGLE);
            if (toggle === null) return;
            event.preventDefault();
            toggle.focus();
          }}
        >
          <DropdownMenuItem
            onSelect={() => {
              chosen.current = true;
              void registry.run(command.id);
            }}
          >
            {command.label}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );

  return (
    // Apart from Design | Content while it shows, so it doesn't read as a third choice there.
    <div className={`flex shrink-0 ${level === "advanced" ? "ml-1.5" : ""}`}>
      {/* Always there, empty in Simple until Advanced has been on: a screen reader watches a
          region that's already there, and may not say one that appears with its words, as
          LiveEmptyState's (#1741). Named, to be told from the bar's other statuses. */}
      <span role="status" aria-label={t("shell.advancedMark.region")} className="sr-only">
        {status}
      </span>
      {mark}
    </div>
  );
}
