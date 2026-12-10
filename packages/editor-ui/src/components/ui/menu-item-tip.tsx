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
      <WithTooltip tooltip={<DisabledReason>{unavailable}</DisabledReason>}>
        {cloneElement(children, {
          // A caller's own description is kept, the reason's after it.
          "aria-describedby": [children.props["aria-describedby"], description]
            .filter((each) => each !== undefined && each !== "")
            .join(" "),
        })}
      </WithTooltip>
      {/* Marked, so the walk of a menu (`e2e/app/menu-reasons.ts`) knows it for a reason. */}
      <span id={description} data-slot="menu-item-reason" hidden>
        {unavailable}
      </span>
    </>
  );
}
