import type { ReactNode } from "react";
import { cn } from "../../lib/cn.js";
import { WithTooltip } from "./tooltip.js";

/**
 * Text cut short with an ellipsis where it doesn't fit, whole in a tooltip only while it's cut:
 * on pointing at it, and on the keyboard's focus of the control round it (#1731, UI rules §8.4).
 * `text` is what the tooltip says, and what shows unless `children` show it otherwise (a layer's
 * name and its kind). `className` places it in its row (`min-w-0`).
 *
 * For text that is its own tooltip's trigger. A control whose own box cuts its text (a button, a
 * menu's item, a picker's row) takes `WithTooltip whenCut` round it instead, so the tooltip opens
 * on the control, where the pointer is (#2746).
 */
export function CutText({
  text,
  className,
  children,
}: {
  readonly text: string;
  readonly className?: string | undefined;
  readonly children?: ReactNode;
}) {
  return (
    <WithTooltip tooltip={text} whenCut>
      <span className={cn("truncate", className)}>{children ?? text}</span>
    </WithTooltip>
  );
}
