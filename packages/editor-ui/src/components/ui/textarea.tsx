import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import { fieldControlClass } from "../edit/field-control.js";

/**
 * Several lines the person types in (a description, a postal address): {@link Input}'s look, four
 * lines high, not resized by hand (#2000). A `className` is added last.
 */
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea {...props} className={cn(fieldControlClass, "h-16 resize-none py-1", className)} />
  );
}
