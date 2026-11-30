import { cn } from "../../lib/cn.js";

/** Styles shared by the Edit panel's single-line controls: compact (28 px), on the input colour. */
export const fieldControlClass = cn(
  "h-7 w-full min-w-0 rounded-sm border border-control-edge bg-input px-2 text-sm text-foreground",
  "outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-disabled",
  "aria-invalid:border-destructive",
);

/** A control's `aria-describedby`: the ids given (its error, then its help), or none. */
export const describedBy = (...ids: readonly (string | undefined)[]): string | undefined =>
  ids.filter((id) => id !== undefined).join(" ") || undefined;
