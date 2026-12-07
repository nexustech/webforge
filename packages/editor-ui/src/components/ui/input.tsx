import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import { fieldControlClass } from "../edit/field-control.js";

/**
 * A one-line control the person types in: compact (28 px), on the input colour, the focus ring,
 * red-edged while `aria-invalid`, muted while disabled (#2000). A `className` is added last, so a
 * width (`w-24`) or padding replaces the control's own.
 */
export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input {...props} className={cn(fieldControlClass, className)} />;
}
