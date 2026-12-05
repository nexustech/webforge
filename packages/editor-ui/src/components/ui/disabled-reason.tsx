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
 * A menu or command box row's props for why it's off, while it says (#1010): two lines tall, not
 * one (`menuStyles.row` is 24 px), and described by the reason, which is read after its name. Give
 * a row that shows a {@link LabelWithReason} these too.
 */
export function reasonRow(reason: DisabledReasonText | undefined): {
  readonly className?: string;
  readonly "aria-description"?: string;
} {
  return reason === undefined
    ? {}
    : { className: "h-auto min-h-6 py-0.5", "aria-description": reason };
}

/**
 * A menu or command box row's name, with why it's off under it while it says (#1010, #1677). The
 * row is described by the reason ({@link reasonRow}, `aria-description`), so the line is hidden
 * from screen readers, not read as part of the row's name.
 */
export function LabelWithReason({
  name,
  reason,
}: {
  readonly name: ReactNode;
  readonly reason: DisabledReasonText | undefined;
}) {
  if (reason === undefined) return name;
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
