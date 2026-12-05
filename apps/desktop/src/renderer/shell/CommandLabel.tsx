import { LabelWithReason, reasonRow } from "@webforge/editor-ui";
import type { DisabledReasonText } from "@webforge/i18n";
import type { Command } from "./commands.js";

/** Why `command` is disabled, while it is and its owner says (#1010). */
export const reasonOf = (command: Command): DisabledReasonText | undefined =>
  command.enabled === false ? command.disabledReason : undefined;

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
