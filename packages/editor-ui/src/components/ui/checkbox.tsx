import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.js";

/** Props of {@link Checkbox}: a checkbox `<input>`'s, but its type, and the label beside it. */
export type CheckboxProps = Omit<ComponentProps<"input">, "type" | "children"> & {
  /** Already translated: shown to the box's right, and its name. */
  readonly label: ReactNode;
};

/**
 * A checkbox with its label to the right (#2000). The label is the box's target too, so the whole
 * row is at least the 24 px a target needs (LF-18); its label is muted while it's disabled. Its
 * focus is the theme's own `:focus-visible` outline, the one `focus-ring` draws (UI rules §8.4).
 * A `className` goes on the box.
 */
export function Checkbox({ label, className, ...props }: CheckboxProps) {
  return (
    <label
      {...(props.id === undefined ? {} : { htmlFor: props.id })}
      className="flex min-h-7 items-center gap-2 text-sm has-[:disabled]:text-disabled"
    >
      <input {...props} type="checkbox" className={cn("size-4 accent-primary", className)} />
      {label}
    </label>
  );
}
