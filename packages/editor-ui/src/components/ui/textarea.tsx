import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import { fieldControlClass } from "./field-control.js";

/** Props of {@link Textarea}. */
type TextareaProps = ComponentProps<"textarea"> & {
  /**
   * Grows with its text, from three whole lines, so a long message can be read before it's sent
   * (#2648): the browser sizes it (`field-sizing: content`), and it shrinks back as its text goes.
   * The caller sets where it stops with a `max-h-*` class, past which it scrolls inside itself; the
   * three lines win over a smaller one.
   */
  readonly grow?: boolean;
};

/**
 * Several lines the person types in (a description, a postal address): {@link Input}'s look, nearly
 * three lines high, not resized by hand (#2000). A `className` is added last.
 */
export function Textarea({ className, grow = false, ...props }: TextareaProps) {
  return (
    <textarea
      {...props}
      className={cn(
        fieldControlClass,
        "resize-none py-1",
        // Three lines, its padding and its border: what `rows={3}` gave, which `field-sizing` ignores.
        grow
          ? "field-sizing-content h-auto min-h-[calc(3lh+--spacing(2)+2px)] overflow-y-auto"
          : "h-16",
        className,
      )}
    />
  );
}
