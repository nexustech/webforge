import { cn } from "../../lib/cn.js";

/**
 * The look of a control the person types in or chooses from: compact (28 px), on the input colour.
 * Code draws editor-ui's `Input`, `Textarea` or `Select`, which own it (#2000, #2140); outside
 * editor-ui, `biome.json`'s `noRestrictedImports` says who else may import it, and why (an
 * override, which repeats the base list's paths: one added there goes in both). Inside, a
 * button drawn as a control (the colour picker's) keeps it.
 * Disabled, it looks off as well as reading so (#1744): the muted fill a disabled button has, and
 * the faint `border` edge, under 3:1 on what it sits on, as an inactive control's may be.
 */
export const fieldControlClass = cn(
  "h-7 w-full min-w-0 rounded-sm border border-control-edge bg-input px-2 text-sm text-foreground",
  "outline-none focus-visible:focus-ring",
  "disabled:border-border disabled:bg-muted disabled:text-disabled",
  "aria-invalid:border-destructive",
);

/**
 * The same look for a box of text that isn't a form control: an editor's editable element, such as
 * rich text's (#2853), which the browser has no `disabled` for. It grows with its text, from three
 * lines to twelve, past which it scrolls inside itself.
 */
export const editableBoxClass = cn(
  fieldControlClass,
  "h-auto min-h-[calc(3lh+var(--spacing)*2+2px)] max-h-[calc(12lh+var(--spacing)*2+2px)]",
  "overflow-y-auto py-1 break-words whitespace-pre-wrap",
  "aria-disabled:border-border aria-disabled:bg-muted aria-disabled:text-disabled",
);

/**
 * A control's `aria-describedby`: the ids given (its error, then its help), or none. An empty one
 * is none.
 */
export const describedBy = (...ids: readonly (string | undefined)[]): string | undefined =>
  ids.filter((id) => id !== undefined && id !== "").join(" ") || undefined;
