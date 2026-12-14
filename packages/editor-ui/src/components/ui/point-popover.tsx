import { Popover as PopoverPrimitive } from "radix-ui";
import { type ComponentProps, type ReactNode, type RefObject, useRef } from "react";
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
 *
 * Or it opens from an `anchor`, a control of the caller's that acts as its trigger (#2447): it
 * follows the control as the window lays out again, a click on the control isn't a click outside
 * (so the control's own click can close it), and closing gives the control the focus back, unless
 * the person took it elsewhere: a click or a Tab outside leaves it where they put it.
 */
export function PointPopover({
  at,
  size,
  anchor,
  open,
  onOpenChange,
  label,
  side,
  sideOffset = 4,
  onOpenAutoFocus,
  onCloseAutoFocus,
  className,
  children,
}: (
  | {
      readonly at: MenuPoint;
      readonly size?: { readonly width: number; readonly height: number } | undefined;
      readonly anchor?: undefined;
    }
  | {
      readonly anchor: RefObject<HTMLElement | null>;
      readonly at?: undefined;
      readonly size?: undefined;
    }
) & {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Its name, as a dialog's. */
  readonly label: string;
  readonly side?: ComponentProps<typeof PopoverPrimitive.Content>["side"];
  readonly sideOffset?: number;
  /** As Radix's: prevent it to leave the focus where it is, on the `anchor`, say. */
  readonly onOpenAutoFocus?: ComponentProps<typeof PopoverPrimitive.Content>["onOpenAutoFocus"];
  readonly onCloseAutoFocus?: ComponentProps<typeof PopoverPrimitive.Content>["onCloseAutoFocus"];
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const collision = useMenuCollision(POPOVER_EDGE_ROOM);
  // Whether it closed as the person went elsewhere, a click or the focus outside the anchor.
  const elsewhere = useRef(false);
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {anchor === undefined ? (
        <PopoverPrimitive.Anchor asChild>
          <span
            aria-hidden
            className="pointer-events-none fixed size-0"
            style={{ left: at.x, top: at.y, width: size?.width, height: size?.height }}
          />
        </PopoverPrimitive.Anchor>
      ) : (
        <PopoverPrimitive.Anchor virtualRef={anchor} />
      )}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          aria-label={label}
          side={side}
          align="center"
          sideOffset={sideOffset}
          collisionPadding={collision}
          className={cn(POPOVER_SURFACE_CLASSES, "p-2", className)}
          onInteractOutside={(event) => {
            // The anchor is its trigger: its own click opens and closes it. The focus moving onto
            // it (Shift+Tab from inside) leaves it open too: a caller whose popover holds the focus
            // closes it there itself, if it should.
            const target = event.target;
            if (target instanceof Node && anchor?.current?.contains(target)) {
              event.preventDefault();
            } else {
              elsewhere.current = true;
            }
          }}
          {...(onOpenAutoFocus === undefined ? {} : { onOpenAutoFocus })}
          // Where the caller says the focus goes; else, from an anchor, back to it, unless the
          // person took it elsewhere (as Radix's own non-modal popover does with its trigger).
          // Inline, as an event handler: the React Compiler can't tell one in a spread from a read
          // of the refs during render.
          onCloseAutoFocus={(event) => {
            if (onCloseAutoFocus !== undefined) {
              onCloseAutoFocus(event);
              return;
            }
            if (anchor === undefined) return;
            event.preventDefault();
            if (!elsewhere.current) anchor.current?.focus();
            elsewhere.current = false;
          }}
        >
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
