import type { DisabledReasonText } from "@webforge/i18n";
import { InfoIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.js";

/**
 * Why a control is off, as every menu, the command box and every disabled control's tooltip shows
 * it (UR-11, #1773): under its item, after a small grey info mark, at 12 px, upright, in the muted
 * text colour. It sets its own colour, so it's the brighter of the two beside a dimmed item's name:
 * the part worth reading. The mark is hidden from screen readers, which hear the reason as the
 * item's description (`aria-description` on a menu row, `aria-describedby` on a control). Its text
 * comes from `reason(key)` only (#1796).
 */
export function DisabledReason({
  className,
  children,
  ...props
}: Omit<ComponentProps<"span">, "children"> & { readonly children: DisabledReasonText }) {
  return (
    <span
      data-slot="disabled-reason"
      className={cn(
        "flex items-start gap-1 text-2xs font-normal not-italic text-muted-foreground",
        className,
      )}
      {...props}
    >
      {/* 12 px wherever it is (a menu's rows and a tooltip size their icons otherwise), on its
          first line's middle (a 16 px line). */}
      <InfoIcon aria-hidden className="mt-0.5 size-3! shrink-0" />
      <span>{children}</span>
    </span>
  );
}

/**
 * The line under a field, the Edit panel's or a form's: its help, or, while the field is off, why,
 * in the help's place (UR-11, #2272). The caller gives both, and never copies one into the other.
 * Nothing with neither.
 */
export function HelpLine({
  id,
  help,
  reason,
}: {
  /** What the control's `aria-describedby` names, where it names this line itself. */
  readonly id?: string | undefined;
  readonly help: string | undefined;
  readonly reason: DisabledReasonText | undefined;
}) {
  if (help === undefined && reason === undefined) return null;
  return (
    <p id={id} className="m-0 text-2xs text-muted-foreground">
      {reason === undefined ? help : <DisabledReason>{reason}</DisabledReason>}
    </p>
  );
}

/**
 * A menu or command box row's props for why it's off, while it says (#1010): two lines tall, not
 * one (`menuStyles.row` is 24 px), and described by the reason, which is read after its name. Give
 * a row that shows a {@link LabelWithReason} these too.
 */
export function reasonRow(
  reason: DisabledReasonText | undefined,
  /** Whether the row shows it, or another row of its run does ({@link reasonsShown}). */
  shown = true,
): {
  readonly className?: string;
  readonly "aria-description"?: string;
} {
  if (reason === undefined) return {};
  return shown
    ? { className: "h-auto min-h-6 py-0.5", "aria-description": reason }
    : { "aria-description": reason };
}

/**
 * Whether a menu item can be chosen (#2251, UR-11), as a `Button`'s `unavailable` says: available,
 * or off with its reason. The item's label shows the reason (`LabelWithReason`, `CommandLabel`);
 * its row is off, described by the reason, and grows for the reason's line where it shows.
 */
export type MenuItemAvailability = {
  /** Why it's off, from `reason()`, or `false` (or nothing) while it's available. */
  readonly unavailable?: false | DisabledReasonText | undefined;
  /** Whether its row shows the reason, or another row of its run does ({@link reasonsShown}). */
  readonly reasonShown?: boolean | undefined;
};

/**
 * A menu item has no `disabled` of its own (#2251): it's off through `unavailable`, with its reason,
 * so it can't be off without one, as a `Button` can't (#2187).
 */
export type NoDisabled = { readonly disabled?: never };

/**
 * A plain menu item's {@link MenuItemAvailability}, with where its reason shows: in a line under it
 * (the default), or in a tooltip (UR-15, the Edit panel's Resets, #2251). Off with a tooltip, the
 * item stays focusable: the arrow keys and the pointer reach it and open its tooltip, choosing it
 * does nothing and the menu stays open, and it's described by the reason (`aria-describedby`, from
 * {@link MenuItemTip}).
 */
export type PlainMenuItemAvailability = MenuItemAvailability & {
  readonly reasonAs?: "line" | "tooltip" | undefined;
};

/** Greyed out while it's off and focusable, highlighted or not (UR-15). */
const OFF_FOCUSABLE = "aria-disabled:text-disabled aria-disabled:data-[highlighted]:text-disabled";

/** Choosing an item that's off and focusable: nothing, with the menu left open (UR-15). */
const keepOpen = (event: Event) => event.preventDefault();

/**
 * The props a menu item gives its Radix item from its {@link MenuItemAvailability}: off with its
 * reason, never off without one. Its classes are the item's own (`base`), then the reason's row,
 * then the caller's (`className`), which win.
 */
export function menuItemOff(
  { unavailable, reasonShown = true }: MenuItemAvailability,
  base: string,
  className?: string,
): {
  readonly disabled?: true;
  readonly className: string;
  readonly "aria-description"?: string;
} {
  if (unavailable === undefined || unavailable === false) return { className: cn(base, className) };
  const row = reasonRow(unavailable, reasonShown);
  return { disabled: true, ...row, className: cn(base, row.className, className) };
}

/**
 * {@link menuItemOff} for a plain item, which can say why in a tooltip instead (UR-15): then it's
 * `aria-disabled` rather than Radix's `disabled`, so it keeps the focus, and choosing it does
 * nothing, with the menu left open.
 */
export function plainMenuItemOff(
  availability: PlainMenuItemAvailability,
  base: string,
  className?: string,
): ReturnType<typeof menuItemOff> & {
  readonly "aria-disabled"?: true;
  readonly onSelect?: (event: Event) => void;
} {
  const { unavailable, reasonAs } = availability;
  if (reasonAs !== "tooltip" || unavailable === undefined || unavailable === false) {
    return menuItemOff(availability, base, className);
  }
  return {
    "aria-disabled": true,
    onSelect: keepOpen,
    className: cn(base, OFF_FOCUSABLE, className),
  };
}

/**
 * Which of a menu's rows show their reason (#2187; product owner, 9 Dec 2026): a run of rows in a
 * row sharing one reason shows it once, under the last, so a menu with nothing selected keeps its
 * height; each row of the run is still described by it ({@link reasonRow}). A row whose reason
 * differs, an available row and a separator (`startsGroup`) each end a run.
 */
export function reasonsShown<T>(
  rows: readonly T[],
  reasonOf: (row: T) => DisabledReasonText | undefined,
  startsGroup: (row: T) => boolean = () => false,
): boolean[] {
  return rows.map((row, index) => {
    const reason = reasonOf(row);
    if (reason === undefined) return false;
    const next = rows[index + 1];
    return next === undefined || startsGroup(next) || reasonOf(next) !== reason;
  });
}

/**
 * A menu or command box row's name, with why it's off under it while it says (#1010, #1677). The
 * row is described by the reason ({@link reasonRow}, `aria-description`), so the line is hidden
 * from screen readers, not read as part of the row's name.
 */
export function LabelWithReason({
  name,
  reason,
  shown = true,
}: {
  readonly name: ReactNode;
  readonly reason: DisabledReasonText | undefined;
  /** Whether it shows the reason, or another row of its run does ({@link reasonsShown}). */
  readonly shown?: boolean;
}) {
  if (reason === undefined || !shown) return name;
  return (
    // No gap: a menu at its height limit in a 640 px window has no room for one (#1714).
    <span className="flex min-w-0 flex-col">
      <span>{name}</span>
      <DisabledReason aria-hidden>{reason}</DisabledReason>
    </span>
  );
}

/**
 * A disabled control's tooltip (#1010, #1011): what it does, then why it's off, on lines of their
 * own. The reason alone where there's no tip, and the tip alone where there's no reason.
 */
export function tipWithReason(tip: ReactNode, reason: DisabledReasonText | undefined): ReactNode {
  if (reason === undefined) return tip;
  if (tip === undefined) return <DisabledReason>{reason}</DisabledReason>;
  return (
    <span className="flex flex-col gap-0.5">
      <span>{tip}</span>
      {/* Unseen in the column; parts the two when it's read as one description. */}{" "}
      <DisabledReason>{reason}</DisabledReason>
    </span>
  );
}
