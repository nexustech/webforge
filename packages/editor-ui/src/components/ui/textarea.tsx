import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import { fieldControlClass } from "./field-control.js";

/** Props of {@link Textarea}. */
type TextareaProps = ComponentProps<"textarea"> & {
  /**
   * Grows with its text, from `rows` whole lines (3 when left out), so a long message can be read
   * before it's sent (#2648): the browser sizes it (`field-sizing: content`), and it shrinks back
   * as its text goes. The caller sets where it stops with a `max-h-*` class, past which it scrolls
   * inside itself; its `rows` win over a smaller one. Empty, it's sized to its placeholder.
   */
  readonly grow?: boolean;
};

/**
 * Several lines the person types in (a description, a postal address): {@link Input}'s look, nearly
 * three lines high, not resized by hand (#2000). A `className` is added last.
 */
export function Textarea({ className, grow = false, rows, style, ...props }: TextareaProps) {
  return (
    <textarea
      {...props}
      rows={rows}
      // Its rows, its padding and its border: what `rows` gave, which `field-sizing` ignores.
      style={
        grow ? { minHeight: `calc(${rows ?? 3}lh + var(--spacing) * 2 + 2px)`, ...style } : style
      }
      className={cn(
        fieldControlClass,
        "resize-none py-1",
        grow ? "field-sizing-content h-auto overflow-y-auto" : "h-16",
        className,
      )}
    />
  );
}
