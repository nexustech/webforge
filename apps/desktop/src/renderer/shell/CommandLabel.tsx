import { LabelWithReason } from "@webforge/editor-ui";
import type { Command } from "./commands.js";

/** Why `command` is disabled, while it is and its owner says (#1010). */
export const reasonOf = (command: Command): string | undefined =>
  command.enabled === false ? command.disabledReason : undefined;

/**
 * A menu or command box row's props for why it's disabled, while it says (#1010): two lines tall,
 * not one (`menuStyles.row` is 24 px), and described by the reason, which is read after its name.
 * For a row that isn't a command's (#1677); a command's is {@link reasonRowProps}.
 */
export function reasonRow(reason: string | undefined): {
  readonly className?: string;
  readonly "aria-description"?: string;
} {
  return reason === undefined
    ? {}
    : { className: "h-auto min-h-6 py-0.5", "aria-description": reason };
}

/** {@link reasonRow} for `command`'s reason, while it's disabled and says why. */
export const reasonRowProps = (command: Command) => reasonRow(reasonOf(command));

/**
 * A command's name in a menu or the command box, with why it's disabled under it while it is
 * (#1010): "Undo", then "Nothing to undo." The row is described by the reason
 * ({@link reasonRowProps}), so it isn't part of the row's name.
 */
export function CommandLabel({
  command,
  label,
}: {
  readonly command: Command;
  /** Its name here, when not its label: the command box's `paletteLabel`. */
  readonly label?: string;
}) {
  return <LabelWithReason name={label ?? command.label} reason={reasonOf(command)} />;
}
