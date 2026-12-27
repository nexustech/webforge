import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  useEditorLevel,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { CodeIcon } from "lucide-react";
import { type ReactElement, useRef, useState } from "react";
import { useCommand, useCommandRegistry } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { TAG_BUTTON, TitleBarTag } from "./TitleBarTag.js";
import { TITLE_BAR_FOLDS } from "./title-bar-folds.js";

/**
 * The control focus goes to once the mark has gone: Design | Content's chosen mode, the nearest
 * control before it in the title bar (#1749).
 */
const MODE_TOGGLE = "[data-slot='title-bar'] [data-slot='toggle-group-item'][data-state='on']";

/**
 * The title bar's mark while Advanced mode is on (UR-9, #1749): a {@link TitleBarTag}, "Advanced"
 * in a wide title bar and its icon in a narrower one, at every width, as a mode is always shown.
 * Pressing it offers **Use Simple Mode** in a menu, so a stray press doesn't change the Edit panel.
 * In Simple mode nothing shows.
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

  const menu = (trigger: ReactElement) =>
    command === undefined ? null : (
      // Not modal, as the title bar's other menus: the editor stays as it is behind it.
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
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
      {level === "advanced" && command !== undefined ? (
        <TitleBarTag
          fold={TITLE_BAR_FOLDS.advanced.advancedMark}
          description={t("shell.advancedMark.description")}
          wideClassName="h-8"
          wide={(describedBy) =>
            menu(
              <Button
                variant="ghost"
                size="sm"
                className={`h-8 gap-1.5 px-2 ${TAG_BUTTON}`}
                aria-describedby={describedBy}
              >
                <CodeIcon aria-hidden className="size-3.5" />
                {t("shell.advancedMark")}
              </Button>,
            )
          }
          folded={(describedBy) =>
            menu(
              <Button
                variant="ghost"
                // An icon button's size, the least a target may be (L4).
                size="icon"
                className={TAG_BUTTON}
                tooltip={t("shell.advancedMark.description")}
                aria-describedby={describedBy}
              >
                <CodeIcon aria-hidden className="size-3.5" />
                <span className="sr-only">{t("shell.advancedMark")}</span>
              </Button>,
            )
          }
        />
      ) : null}
    </div>
  );
}
