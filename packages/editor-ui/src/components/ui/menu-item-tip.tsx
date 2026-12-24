import type { ReactElement } from "react";
import { DisabledReason, type PlainMenuItemAvailability } from "./disabled-reason.js";
import { WithTooltip } from "./tooltip.js";

/**
 * A plain menu item, with its reason in a tooltip while it's off and `reasonAs` is `"tooltip"`
 * (UR-15, #2251): shown as the pointer or the arrow keys reach it, and its description for a screen
 * reader (`aria-describedby`, from {@link WithTooltip}, as the item is `aria-disabled`). Otherwise
 * the item as it is.
 */
export function MenuItemTip({
  unavailable,
  reasonAs,
  children,
}: Pick<PlainMenuItemAvailability, "unavailable" | "reasonAs"> & {
  readonly children: ReactElement<{ readonly "aria-describedby"?: string | undefined }>;
}) {
  if (reasonAs !== "tooltip" || unavailable === undefined || unavailable === false) return children;
  return (
    <WithTooltip tooltip={<DisabledReason>{unavailable}</DisabledReason>}>{children}</WithTooltip>
  );
}
