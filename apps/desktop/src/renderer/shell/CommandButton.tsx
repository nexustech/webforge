import {
  Button,
  type ButtonProps,
  buttonVariants,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  formatShortcut,
  reasonsShown,
  withKeys,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CommandLabel, commandItemProps, reasonOf } from "./CommandLabel.js";
import { useCommandRegistry, useCommands } from "./command-context.js";
import type { CommandId } from "./command-ids.js";
import type { Command } from "./commands.js";

/** Props of {@link CommandButton}. */
export type CommandButtonProps = {
  readonly commandId: CommandId;
  readonly icon: ReactNode;
  /**
   * A short visible label ("Export"). Without it the button shows the part of the command's status
   * that most needs doing ("5 to fix", of "5 to fix · 13 tips"), if it has one, else only its icon.
   */
  readonly text?: string;
  /**
   * Shows the least of the command's status ("5", or its icon alone), for want of room (#3080). Its
   * tooltip and its name keep the whole.
   */
  readonly compact?: boolean;
  /** Ghost unless given: Publish is the title bar's one filled button (#1009). */
  readonly variant?: ButtonProps["variant"];
};

/** A button with words beside its icon, in place of the icon's square. */
const WORDED = "w-auto px-2.5";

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
  compact = false,
  variant = "ghost",
}: CommandButtonProps) {
  const registry = useCommandRegistry();
  const commands = useCommands();
  const command = commands.find((each) => each.id === commandId);
  const more = commands.filter((each) => each.more === commandId);
  if (command === undefined) return null;
  const { status } = command;
  // "Site Check: 5 to fix · 13 tips": the label first, where the button shows only the status.
  const name =
    status === undefined
      ? (command.fullLabel ?? command.label)
      : t("shell.withStatus", { name: command.label, status });
  const tip = withKeys(name, command.shortcut);
  const shown = text ?? (compact ? command.leastStatus : (command.shortStatus ?? status));

  // `disabled` is always given, so it doesn't come and go, which would remount the button.
  const button = (
    <Button
      variant={variant}
      size="icon"
      className={cn("[&_svg]:transition-colors", shown !== undefined && WORDED)}
      // Off, it says why, and keeps the keyboard's focus (#2187).
      tooltip={tip}
      unavailable={reasonOf(command) ?? false}
      // Found by the tour, which points at it (OB-3).
      data-command={commandId}
      // A status alone doesn't say what it counts: the label goes first.
      aria-label={text ?? (status === undefined ? command.label : name)}
      onClick={() => registry.run(commandId)}
    >
      {icon}
      {shown === undefined ? null : <span>{shown}</span>}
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

/**
 * The room a {@link CommandButton} showing `text` takes, for a layout to keep: as wide as one, and
 * nothing to read, press or find. The words are drawn by CSS, so no search of the page's text finds
 * them.
 */
export function CommandButtonRoom({
  icon,
  text,
}: {
  readonly icon: ReactNode;
  readonly text: string;
}) {
  return (
    <span
      aria-hidden
      data-words={text}
      className={cn(
        buttonVariants({ variant: "ghost", size: "icon" }),
        WORDED,
        "after:content-[attr(data-words)]",
      )}
    >
      {icon}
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
    // Not modal, as the title bar's other menus: the title bar stays as it is behind it.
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
