import { cloneElement, type ReactElement, useId } from "react";
import { DisabledReason, type PlainMenuItemAvailability } from "./disabled-reason.js";
import { WithTooltip } from "./tooltip.js";

/**
 * A plain menu item, with its reason in a tooltip while it's off and `reasonAs` is `"tooltip"`
 * (UR-15, #2251): shown as the pointer or the arrow keys reach it, and its description for a screen
 * reader (`aria-describedby`, a hidden copy that stays in the page). Otherwise the item as it is.
 */
export function MenuItemTip({
  unavailable,
  reasonAs,
  children,
}: Pick<PlainMenuItemAvailability, "unavailable" | "reasonAs"> & {
  readonly children: ReactElement<{ readonly "aria-describedby"?: string | undefined }>;
}) {
  const description = useId();
  if (reasonAs !== "tooltip" || unavailable === undefined || unavailable === false) return children;
  return (
    <>
      <WithTooltip tooltip={<DisabledReason aria-hidden>{unavailable}</DisabledReason>}>
        {cloneElement(children, { "aria-describedby": description })}
      </WithTooltip>
      <span id={description} hidden>
        {unavailable}
      </span>
    </>
  );
}
