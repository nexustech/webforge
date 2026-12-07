import { cn } from "../../lib/cn.js";

/**
 * The look a form's button-like choice shares (#2000): a day a shop opens, an image to pick. A
 * label around a hidden radio or checkbox, edged, showing its input's focus; chosen, the accent
 * fill. Disabled (#1010): muted text, and a chosen one a muted fill and edge. Each adds its layout.
 */
export function choiceChipClass(selected: boolean): string {
  return cn(
    "cursor-pointer rounded-sm border border-border text-xs",
    "has-[:focus-visible]:focus-ring",
    selected && "border-selected-edge bg-accent text-accent-foreground",
    "has-[:disabled]:cursor-default has-[:disabled]:text-disabled",
    selected && "has-[:disabled]:border-disabled has-[:disabled]:bg-muted",
  );
}
