import { ScrollArea as ScrollAreaPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";

/** A scrolling region with thin (7 px) scrollbars in the theme's thumb colour. */
export function ScrollArea({
  className,
  children,
  ...props
}: ComponentProps<typeof ScrollAreaPrimitive.Root>) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      {/* Focusable, so keyboard users can scroll it even when it holds no controls (WCAG 2.1.1).
          Radix wraps the content in a `display: table` box, which grows to its widest row rather
          than letting a long label end in an ellipsis at the edge (#2707); a block is the
          viewport's width, and content wider than it still scrolls sideways under a horizontal
          `ScrollBar`. */}
      <ScrollAreaPrimitive.Viewport
        data-slot="scroll-area-viewport"
        tabIndex={0}
        className="size-full rounded-[inherit] outline-none focus-visible:focus-ring-inset [&>div]:block!"
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
}

/**
 * A scroll area's scrollbar; {@link ScrollArea} adds the vertical one. Above the panels' dividers
 * (`z-20`, a divider is `z-10`): a divider's 8 px grab area reaches 4 px over a panel's edge, and
 * took a press on the right of the scrollbar beside it as a resize (#1164).
 */
export function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: ComponentProps<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>) {
  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      data-slot="scroll-area-scrollbar"
      orientation={orientation}
      className={cn(
        "z-20 flex touch-none select-none p-px",
        orientation === "vertical" ? "h-full w-[7px]" : "h-[7px] flex-col",
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb
        data-slot="scroll-area-thumb"
        className="relative flex-1 rounded-full bg-(--scrollbar-thumb) hover:bg-(--scrollbar-thumb-hover)"
      />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  );
}
