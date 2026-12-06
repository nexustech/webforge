import { cn } from "../../lib/cn.js";

/**
 * Styles shared by the Edit panel's single-line controls: compact (28 px), on the input colour.
 * Disabled, it looks off as well as reading so (#1744): the muted fill a disabled button has, and
 * the faint `border` edge, under 3:1 on what it sits on, as an inactive control's may be.
 */
export const fieldControlClass = cn(
  "h-7 w-full min-w-0 rounded-sm border border-control-edge bg-input px-2 text-sm text-foreground",
  "outline-none focus-visible:focus-ring",
  "disabled:border-border disabled:bg-muted disabled:text-disabled",
  "aria-invalid:border-destructive",
);

/** A control's `aria-describedby`: the ids given (its error, then its help), or none. */
export const describedBy = (...ids: readonly (string | undefined)[]): string | undefined =>
  ids.filter((id) => id !== undefined).join(" ") || undefined;
