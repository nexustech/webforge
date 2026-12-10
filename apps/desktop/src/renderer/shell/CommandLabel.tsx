import { LabelWithReason, type MenuItemAvailability, reasonRow } from "@webforge/editor-ui";
import type { DisabledReasonText } from "@webforge/i18n";
import type { Command } from "./commands.js";

/** Why `command` is disabled, while it is and its owner says (#1010). */
export const reasonOf = (command: Command): DisabledReasonText | undefined =>
  command.enabled === false ? command.disabledReason : undefined;

/**
 * A full label, wrapping past 22 rem, a long word too, so none of it is cut and the menu doesn't
 * widen past the window (#1739). The limit is the label's, not the menu's: a menu's other rows keep
 * their width, a long reason on one line as before (#1181's heights).
 */
const wrapping = (text: string) => <span className="min-w-0 max-w-88 break-words">{text}</span>;

/** A row as tall as its name's lines (#1739), still a 24 px target on one line. */
const GROWS = "h-auto min-h-7 py-0.5";

/**
 * A menu or command box row's props for `command`: {@link reasonRow} for its reason, while it's
 * disabled and says why (#1010), and a row that grows to a second line for a full label that wraps
 * there (#1739), never cut (UI rules §1).
 */
export function commandRowProps(
  command: Command,
  /** Whether its row shows its reason, or another of its run does (`reasonsShown`, #2187). */
  reasonShown = true,
): ReturnType<typeof reasonRow> {
  const props = reasonRow(reasonOf(command), reasonShown);
  return command.fullLabel === undefined || props.className !== undefined
    ? props
    : { ...props, className: GROWS };
}

/**
 * A menu item's props for `command` (#2251): off with its reason while it's disabled, which the
 * item turns into its row's description and height, and a row that grows to a second line for a
 * full label that wraps there (#1739), where no reason line already grows it.
 */
export function commandItemProps(
  command: Command,
  /** Whether its row shows its reason, or another of its run does (`reasonsShown`, #2187). */
  reasonShown = true,
): MenuItemAvailability & { readonly className?: string } {
  const unavailable = reasonOf(command);
  const grows = command.fullLabel !== undefined && (unavailable === undefined || !reasonShown);
  return { unavailable, reasonShown, ...(grows ? { className: GROWS } : {}) };
}

/**
 * A command's name in a menu or the command box, with why it's disabled under it while it is
 * (#1010): "Undo", then "Nothing to undo." Its full label where it has one: "Undo Edited Heading
 * text" (#1739). The row is described by the reason ({@link commandRowProps}), so it isn't part of
 * the row's name.
 */
export function CommandLabel({
  command,
  label,
  reasonShown = true,
}: {
  readonly command: Command;
  /** Its name here, when not its full label or label: the command box's `paletteLabel`. */
  readonly label?: string | undefined;
  /** Whether it shows its reason, or another row of its run does (`reasonsShown`, #2187). */
  readonly reasonShown?: boolean;
}) {
  const name =
    label ?? (command.fullLabel === undefined ? command.label : wrapping(command.fullLabel));
  return <LabelWithReason name={name} reason={reasonOf(command)} shown={reasonShown} />;
}
