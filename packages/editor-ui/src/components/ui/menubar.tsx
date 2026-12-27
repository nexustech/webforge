import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { Menubar as MenubarPrimitive } from "radix-ui";
import { type ComponentProps, useEffect, useEffectEvent, useRef, useState } from "react";
import { cn } from "../../lib/cn.js";
import {
  type MenuItemAvailability,
  menuItemOff,
  type NoDisabled,
  type PlainMenuItemAvailability,
  plainMenuItemOff,
} from "./disabled-reason.js";
import { useMenuCollision } from "./menu-clearance.js";
import { focusMovedAway, useMenuClosing } from "./menu-closing.js";
import { MenuItemTip } from "./menu-item-tip.js";
import { menuStyles } from "./menu-styles.js";

/**
 * The app menu bar in the title bar (File, Edit, View, Help). An open menu closes as the bar stops
 * showing, as when the title bar folds or unfolds its titles (#3011): the menu is drawn apart from
 * the bar, so hiding the bar alone would leave it open with its title gone.
 */
export function Menubar({
  className,
  value,
  onValueChange,
  ...props
}: Omit<ComponentProps<typeof MenubarPrimitive.Root>, "ref" | "defaultValue">) {
  const bar = useRef<HTMLDivElement>(null);
  // The open menu, "" for none: the bar's own, unless `value` says.
  const [own, setOwn] = useState("");
  const open = value ?? own;
  const change = (next: string) => {
    setOwn(next);
    onValueChange?.(next);
  };
  const closeIfHidden = useEffectEvent(() => {
    if (bar.current?.checkVisibility() === false) change("");
  });
  const isOpen = open !== "";
  useEffect(() => {
    if (!isOpen || bar.current === null) return;
    const resized = new ResizeObserver(() => closeIfHidden());
    resized.observe(bar.current);
    return () => resized.disconnect();
  }, [isOpen]);
  return (
    <MenubarPrimitive.Root
      ref={bar}
      data-slot="menubar"
      className={cn("flex h-7 items-center gap-0.5", className)}
      value={open}
      onValueChange={change}
      {...props}
    />
  );
}

/** One top-level menu. */
export function MenubarMenu(props: ComponentProps<typeof MenubarPrimitive.Menu>) {
  return <MenubarPrimitive.Menu data-slot="menubar-menu" {...props} />;
}

/** A top-level menu's title (File, Edit…). */
export function MenubarTrigger({
  className,
  ...props
}: ComponentProps<typeof MenubarPrimitive.Trigger>) {
  return (
    <MenubarPrimitive.Trigger
      data-slot="menubar-trigger"
      className={cn(
        "flex h-7 select-none items-center rounded-sm px-1.5 text-sm outline-none hover:bg-hover",
        "focus-visible:focus-ring data-[state=open]:bg-accent",
        className,
      )}
      {...props}
    />
  );
}

/** The open menu. A press on its title while it fades out opens it again (#689). */
export function MenubarContent({
  className,
  align = "start",
  alignOffset = -4,
  sideOffset = 6,
  onAnimationStart,
  onPointerDownOutside,
  onFocusOutside,
  onCloseAutoFocus,
  collisionPadding,
  ...props
}: ComponentProps<typeof MenubarPrimitive.Content>) {
  const closing = useMenuClosing({ onAnimationStart, onPointerDownOutside, onFocusOutside });
  const collision = useMenuCollision(collisionPadding);
  return (
    <MenubarPrimitive.Portal>
      <MenubarPrimitive.Content
        data-slot="menubar-content"
        align={align}
        alignOffset={alignOffset}
        sideOffset={sideOffset}
        collisionPadding={collision}
        className={cn(menuStyles.content, menuStyles.height.menubar, "min-w-48", className)}
        {...props}
        onAnimationStart={closing.onAnimationStart}
        onPointerDownOutside={closing.onPointerDownOutside}
        onFocusOutside={closing.onFocusOutside}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (focusMovedAway(event)) event.preventDefault();
        }}
      />
    </MenubarPrimitive.Portal>
  );
}

/** A menu item. `variant="destructive"` for Delete. */
export function MenubarItem({
  className,
  inset,
  variant = "default",
  unavailable,
  reasonShown,
  reasonAs,
  ...props
}: ComponentProps<typeof MenubarPrimitive.Item> &
  NoDisabled &
  PlainMenuItemAvailability & {
    readonly inset?: boolean;
    readonly variant?: "default" | "destructive";
  }) {
  return (
    <MenuItemTip unavailable={unavailable} reasonAs={reasonAs}>
      <MenubarPrimitive.Item
        data-slot="menubar-item"
        data-variant={variant}
        {...props}
        {...plainMenuItemOff(
          { unavailable, reasonShown, reasonAs },
          cn(menuStyles.item, inset === true && menuStyles.inset),
          className,
        )}
      />
    </MenuItemTip>
  );
}

/** A menu item with a tick when on (View → Advanced mode). */
export function MenubarCheckboxItem({
  className,
  children,
  unavailable,
  reasonShown,
  ...props
}: ComponentProps<typeof MenubarPrimitive.CheckboxItem> & NoDisabled & MenuItemAvailability) {
  return (
    <MenubarPrimitive.CheckboxItem
      data-slot="menubar-checkbox-item"
      {...props}
      {...menuItemOff(
        { unavailable, reasonShown },
        cn(menuStyles.item, menuStyles.inset),
        className,
      )}
    >
      <span className={menuStyles.indicator}>
        <MenubarPrimitive.ItemIndicator>
          <CheckIcon />
        </MenubarPrimitive.ItemIndicator>
      </span>
      {children}
    </MenubarPrimitive.CheckboxItem>
  );
}

/** A line between groups of items. */
export function MenubarSeparator({
  className,
  ...props
}: ComponentProps<typeof MenubarPrimitive.Separator>) {
  return (
    <MenubarPrimitive.Separator
      data-slot="menubar-separator"
      className={cn(menuStyles.separator, className)}
      {...props}
    />
  );
}

/** The keyboard shortcut shown at the end of an item. */
export function MenubarShortcut({ className, ...props }: ComponentProps<"span">) {
  return (
    <span data-slot="menubar-shortcut" className={cn(menuStyles.shortcut, className)} {...props} />
  );
}

/** A submenu (File → Recent sites). */
export function MenubarSub(props: ComponentProps<typeof MenubarPrimitive.Sub>) {
  return <MenubarPrimitive.Sub data-slot="menubar-sub" {...props} />;
}

/** The item that opens a submenu. */
export function MenubarSubTrigger({
  className,
  children,
  unavailable,
  reasonShown,
  ...props
}: ComponentProps<typeof MenubarPrimitive.SubTrigger> & NoDisabled & MenuItemAvailability) {
  return (
    <MenubarPrimitive.SubTrigger
      data-slot="menubar-sub-trigger"
      {...props}
      {...menuItemOff(
        { unavailable, reasonShown },
        cn(menuStyles.item, menuStyles.subTrigger),
        className,
      )}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </MenubarPrimitive.SubTrigger>
  );
}

/** The open submenu. */
export function MenubarSubContent({
  className,
  collisionPadding,
  ...props
}: ComponentProps<typeof MenubarPrimitive.SubContent>) {
  const collision = useMenuCollision(collisionPadding);
  return (
    <MenubarPrimitive.Portal>
      <MenubarPrimitive.SubContent
        data-slot="menubar-sub-content"
        collisionPadding={collision}
        className={cn(menuStyles.content, menuStyles.height.menubar, className)}
        {...props}
      />
    </MenubarPrimitive.Portal>
  );
}
