import { Popover as PopoverPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/cn.js";
import { useMenuCollision } from "./menu-clearance.js";
import type { MenuPoint } from "./row-actions.js";

/**
 * A popover's surface, as the colour picker and {@link PointPopover} draw it: the menus' border,
 * colours and shadow, fading in and out.
 */
export const POPOVER_SURFACE_CLASSES = cn(
  "z-50 rounded-md border border-border-strong bg-popover text-popover-foreground shadow-lg",
  // focus: shown by the control inside it, which takes the focus when it opens
  "outline-none animate-in fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
);

/** Room kept between a popover and the window's edges, in CSS pixels. */
export const POPOVER_EDGE_ROOM = 8;

/**
 * A small popover opened at a point rather than from a button, as {@link MenuPointTrigger} opens a
 * menu: for a field a menu can't hold, as a menu holds only its items (a spacing grip's size in px,
 * #1830). With a `size`, it opens from the box of that size at `at`, never covering it. Not modal:
 * the rest of the window stays as it is. It sits inside the window and below its title bar.
 */
export function PointPopover({
  at,
  size,
  open,
  onOpenChange,
  label,
  side,
  sideOffset = 4,
  onCloseAutoFocus,
  className,
  children,
}: {
  readonly at: MenuPoint;
  readonly size?: { readonly width: number; readonly height: number } | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Its name, as a dialog's. */
  readonly label: string;
  readonly side?: ComponentProps<typeof PopoverPrimitive.Content>["side"];
  readonly sideOffset?: number;
  readonly onCloseAutoFocus?: ComponentProps<typeof PopoverPrimitive.Content>["onCloseAutoFocus"];
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const collision = useMenuCollision(POPOVER_EDGE_ROOM);
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Anchor asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed size-0"
          style={{ left: at.x, top: at.y, width: size?.width, height: size?.height }}
        />
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          aria-label={label}
          side={side}
          align="center"
          sideOffset={sideOffset}
          collisionPadding={collision}
          className={cn(POPOVER_SURFACE_CLASSES, "p-2", className)}
          {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
        >
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
