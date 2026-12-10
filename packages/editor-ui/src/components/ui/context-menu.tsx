import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { ContextMenu as ContextMenuPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import {
  type MenuItemAvailability,
  menuItemOff,
  type NoDisabled,
  type PlainMenuItemAvailability,
  plainMenuItemOff,
} from "./disabled-reason.js";
import { useMenuCollision } from "./menu-clearance.js";
import { MenuItemTip } from "./menu-item-tip.js";
import { menuStyles } from "./menu-styles.js";

/** A right-click menu (canvas, Layers, Pages). */
export function ContextMenu(props: ComponentProps<typeof ContextMenuPrimitive.Root>) {
  return <ContextMenuPrimitive.Root data-slot="context-menu" {...props} />;
}

/** The area that opens the menu on right-click or the context-menu key. */
export function ContextMenuTrigger(props: ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  return <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...props} />;
}

/** The open menu. */
export function ContextMenuContent({
  className,
  collisionPadding,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Content>) {
  const collision = useMenuCollision(collisionPadding);
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        data-slot="context-menu-content"
        collisionPadding={collision}
        className={cn(menuStyles.content, menuStyles.height.contextMenu, className)}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

/** A menu item. `variant="destructive"` for Delete. */
export function ContextMenuItem({
  className,
  inset,
  variant = "default",
  unavailable,
  reasonShown,
  reasonAs,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Item> &
  NoDisabled &
  PlainMenuItemAvailability & {
    readonly inset?: boolean;
    readonly variant?: "default" | "destructive";
  }) {
  return (
    <MenuItemTip unavailable={unavailable} reasonAs={reasonAs}>
      <ContextMenuPrimitive.Item
        data-slot="context-menu-item"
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

/** A menu item with a tick when on. */
export function ContextMenuCheckboxItem({
  className,
  children,
  unavailable,
  reasonShown,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.CheckboxItem> & NoDisabled & MenuItemAvailability) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      data-slot="context-menu-checkbox-item"
      {...props}
      {...menuItemOff(
        { unavailable, reasonShown },
        cn(menuStyles.item, menuStyles.inset),
        className,
      )}
    >
      <span className={menuStyles.indicator}>
        <ContextMenuPrimitive.ItemIndicator>
          <CheckIcon />
        </ContextMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  );
}

/** A heading inside the menu. */
export function ContextMenuLabel({
  className,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Label>) {
  return (
    <ContextMenuPrimitive.Label
      data-slot="context-menu-label"
      className={cn(menuStyles.label, className)}
      {...props}
    />
  );
}

/** A line between groups of items. */
export function ContextMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn(menuStyles.separator, className)}
      {...props}
    />
  );
}

/** The keyboard shortcut shown at the end of an item. */
export function ContextMenuShortcut({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="context-menu-shortcut"
      className={cn(menuStyles.shortcut, className)}
      {...props}
    />
  );
}

/** A submenu. */
export function ContextMenuSub(props: ComponentProps<typeof ContextMenuPrimitive.Sub>) {
  return <ContextMenuPrimitive.Sub data-slot="context-menu-sub" {...props} />;
}

/** The item that opens a submenu. */
export function ContextMenuSubTrigger({
  className,
  children,
  unavailable,
  reasonShown,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.SubTrigger> & NoDisabled & MenuItemAvailability) {
  return (
    <ContextMenuPrimitive.SubTrigger
      data-slot="context-menu-sub-trigger"
      {...props}
      {...menuItemOff(
        { unavailable, reasonShown },
        cn(menuStyles.item, menuStyles.subTrigger),
        className,
      )}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </ContextMenuPrimitive.SubTrigger>
  );
}

/** The open submenu. */
export function ContextMenuSubContent({
  className,
  collisionPadding,
  ...props
}: ComponentProps<typeof ContextMenuPrimitive.SubContent>) {
  const collision = useMenuCollision(collisionPadding);
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.SubContent
        data-slot="context-menu-sub-content"
        collisionPadding={collision}
        className={cn(menuStyles.content, menuStyles.height.contextMenu, className)}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}
