import {
  Button,
  type ButtonProps,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  formatShortcut,
  reasonsShown,
  useEditorLevel,
  withKeys,
} from "@webforge/editor-ui";
import { formatFacts, t } from "@webforge/i18n";
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CommandLabel, commandItemProps, reasonOf } from "./CommandLabel.js";
import { useCommandRegistry, useCommands } from "./command-context.js";
import type { CommandId } from "./command-ids.js";
import type { Command } from "./commands.js";
import { TITLE_BAR_FOLDS } from "./title-bar-folds.js";

/** Props of {@link CommandButton}. */
export type CommandButtonProps = {
  readonly commandId: CommandId;
  readonly icon: ReactNode;
  /**
   * A short visible label ("Export"). Without it the button shows the command's `status`, if it
   * has one ("5 to fix · 13 tips"), else only its icon. Either shows only while the title bar (its
   * container, `title-bar`) has the room ({@link TITLE_BAR_FOLDS}'s `words`), icon only below that,
   * the button still named by it (#1009).
   */
  readonly text?: string;
  /**
   * Whether its text shows at every width, not only on a wide title bar: Publish and Site Check's
   * count, which at 960 px were coloured icons no one could name (#1166). The others keep their
   * tooltips there. A status with a `shortStatus` shows that where the others are icons: "12 to
   * fix", not "12 to fix · 23 tips", which would run under the window's buttons at 960 px.
   */
  readonly alwaysText?: boolean;
  /** Whether its status shows as its `shortStatus` in a wider bar too, which has no room for it. */
  readonly short?: boolean;
  /** Ghost unless given: Publish is the title bar's one filled button (#1009). */
  readonly variant?: ButtonProps["variant"];
};

/**
 * A title-bar button for a registered command. Its tooltip gives the command's full label and
 * shortcut, and while it's disabled why (#1010). Nothing while the command is missing (not
 * contributed yet, as Undo and Publish aren't on the start screen, #1009). Commands that name it
 * as theirs to go with (`more`) make it a split button, with a caret that lists them.
 */
export function CommandButton({
  commandId,
  icon,
  text,
  alwaysText = false,
  short = false,
  variant = "ghost",
}: CommandButtonProps) {
  const registry = useCommandRegistry();
  const commands = useCommands();
  const level = useEditorLevel();
  const command = commands.find((each) => each.id === commandId);
  const more = commands.filter((each) => each.more === commandId);
  if (command === undefined) return null;
  const { words } = TITLE_BAR_FOLDS[level];
  const { status } = command;
  // "Site Check: 5 to fix · 13 tips": the label first, where the button shows only the status.
  const name =
    status === undefined
      ? (command.fullLabel ?? command.label)
      : t("shell.withStatus", { name: command.label, status });
  const tip = withKeys(name, command.shortcut);
  const shown = text ?? (short ? command.shortStatus : undefined) ?? status;
  // On a narrow title bar, the part of the status that most needs doing (#1166): "12 to fix".
  const narrow = alwaysText && text === undefined ? command.shortStatus : undefined;
  // What the button shows is in its name, so someone who speaks to their computer can say it:
  // "0 to fix" isn't in "No problems", as a count is in the whole one.
  const spoken = narrow === undefined || name.includes(narrow) ? name : formatFacts([name, narrow]);

  // `disabled` is always given, so it doesn't come and go, which would remount the button.
  const button = (
    <Button
      variant={variant}
      size="icon"
      className={cn(
        "[&_svg]:transition-colors",
        shown !== undefined && (alwaysText ? "w-auto px-2.5" : words.button),
      )}
      // Off, it says why, and keeps the keyboard's focus (#2187).
      tooltip={tip}
      unavailable={reasonOf(command) ?? false}
      // Found by the tour, which points at it (OB-3).
      data-command={commandId}
      // A status alone doesn't say what it counts: the label goes first.
      aria-label={text ?? (status === undefined ? command.label : spoken)}
      onClick={() => registry.run(commandId)}
    >
      {icon}
      {narrow !== undefined && narrow !== shown ? (
        <>
          <span className={words.folded}>{narrow}</span>
          <span className={words.whole}>{shown}</span>
        </>
      ) : shown === undefined ? null : (
        <span className={alwaysText ? undefined : words.whole}>{shown}</span>
      )}
    </Button>
  );
  if (more.length === 0) {
    return button;
  }
  return (
    <span className="inline-flex">
      {button}
      <MoreMenu name={text ?? command.label} commands={more} />
    </span>
  );
}

/** A split button's caret: the commands that go with the button (LF-13). */
function MoreMenu({
  name,
  commands,
}: {
  readonly name: string;
  readonly commands: readonly Command[];
}) {
  const registry = useCommandRegistry();
  // A run of commands off for one reason shows it once, under the last (UR-13).
  const shown = reasonsShown(commands, reasonOf);
  return (
    // Not modal, as Undo's steps menu beside it: the title bar stays as it is behind it.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="w-7"
          aria-label={t("shell.moreOptions", { name })}
          // Icon-only: named on pointing and on the keyboard's focus too (UI rules §8.4, #1743).
          tooltip={t("shell.moreOptions", { name })}
        >
          <ChevronDownIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {commands.map((command, index) => (
          <DropdownMenuItem
            key={command.id}
            {...commandItemProps(command, shown[index] === true)}
            onSelect={() => void registry.run(command.id)}
          >
            <CommandLabel command={command} reasonShown={shown[index] === true} />
            {command.shortcut === undefined ? null : (
              <DropdownMenuShortcut>{formatShortcut(command.shortcut)}</DropdownMenuShortcut>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
