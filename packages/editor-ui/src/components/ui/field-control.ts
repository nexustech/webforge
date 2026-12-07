import { cn } from "../../lib/cn.js";

/**
 * The look of a control the person types in or chooses from: compact (28 px), on the input colour.
 * New code draws editor-ui's `Input`, `Textarea` or `Select`, which own it (#2000); the app's files
 * that still put it on an `<input>`, `<textarea>` or `<select>` move over as they're next changed
 * (#2140 lists them), and a button drawn as a control (the colour picker's) keeps it.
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
