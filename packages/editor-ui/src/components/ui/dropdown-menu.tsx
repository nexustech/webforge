import { CheckIcon, ChevronRightIcon, CircleIcon } from "lucide-react";
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/cn.js";
import { type MenuItemAvailability, menuItemOff } from "./disabled-reason.js";
import { useMenuCollision } from "./menu-clearance.js";
import { useMenuClosing } from "./menu-closing.js";
import { menuStyles } from "./menu-styles.js";

/** A menu opened from a button: split-button menus (Preview, Export, Publish), "more" menus. */
export function DropdownMenu(props: ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  return <DropdownMenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

/** The button that opens the menu; use `asChild` around a {@link Button}. */
export function DropdownMenuTrigger(props: ComponentProps<typeof DropdownMenuPrimitive.Trigger>) {
  return <DropdownMenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

/** The open menu. A press on its button while it fades out opens it again (#689). */
export function DropdownMenuContent({
  className,
  sideOffset = 4,
  onAnimationStart,
  onPointerDownOutside,
  onFocusOutside,
  collisionPadding,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  const closing = useMenuClosing({ onAnimationStart, onPointerDownOutside, onFocusOutside });
  const collision = useMenuCollision(collisionPadding);
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        collisionPadding={collision}
        className={cn(menuStyles.content, menuStyles.height.dropdownMenu, className)}
        {...props}
        onAnimationStart={closing.onAnimationStart}
        onPointerDownOutside={closing.onPointerDownOutside}
        onFocusOutside={closing.onFocusOutside}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

/** Groups related items for assistive technology. */
export function DropdownMenuGroup(props: ComponentProps<typeof DropdownMenuPrimitive.Group>) {
  return <DropdownMenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />;
}

/** A menu item. `variant="destructive"` for Delete. */
export function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  unavailable,
  reasonShown,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Item> &
  MenuItemAvailability & {
    readonly inset?: boolean;
    readonly variant?: "default" | "destructive";
  }) {
  // Off with its reason (#2251), never off without one.
  const off = menuItemOff({ unavailable, reasonShown });
  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-variant={variant}
      {...props}
      {...off}
      className={cn(menuStyles.item, inset === true && menuStyles.inset, off.className, className)}
    />
  );
}

/** A menu item with a tick when on. */
export function DropdownMenuCheckboxItem({
  className,
  children,
  unavailable,
  reasonShown,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem> & MenuItemAvailability) {
  // Off with its reason (#2251), never off without one.
  const off = menuItemOff({ unavailable, reasonShown });
  return (
    <DropdownMenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      {...props}
      {...off}
      className={cn(menuStyles.item, menuStyles.inset, off.className, className)}
    >
      <span className={menuStyles.indicator}>
        <DropdownMenuPrimitive.ItemIndicator>
          <CheckIcon />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.CheckboxItem>
  );
}

/** A group of {@link DropdownMenuRadioItem}s, one of which is chosen. */
export function DropdownMenuRadioGroup(
  props: ComponentProps<typeof DropdownMenuPrimitive.RadioGroup>,
) {
  return <DropdownMenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}

/** One choice of a {@link DropdownMenuRadioGroup}. */
export function DropdownMenuRadioItem({
  className,
  children,
  unavailable,
  reasonShown,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.RadioItem> & MenuItemAvailability) {
  // Off with its reason (#2251), never off without one.
  const off = menuItemOff({ unavailable, reasonShown });
  return (
    <DropdownMenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      {...props}
      {...off}
      className={cn(menuStyles.item, menuStyles.inset, off.className, className)}
    >
      <span className={menuStyles.indicator}>
        <DropdownMenuPrimitive.ItemIndicator>
          <CircleIcon className="size-2! fill-current" />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.RadioItem>
  );
}

/** A heading inside the menu. */
export function DropdownMenuLabel({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return (
    <DropdownMenuPrimitive.Label
      data-slot="dropdown-menu-label"
      className={cn(menuStyles.label, className)}
      {...props}
    />
  );
}

/** A line between groups of items. */
export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn(menuStyles.separator, className)}
      {...props}
    />
  );
}

/** The keyboard shortcut shown at the end of an item. */
export function DropdownMenuShortcut({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(menuStyles.shortcut, className)}
      {...props}
    />
  );
}

/** A submenu. */
export function DropdownMenuSub(props: ComponentProps<typeof DropdownMenuPrimitive.Sub>) {
  return <DropdownMenuPrimitive.Sub data-slot="dropdown-menu-sub" {...props} />;
}

/** The item that opens a submenu. */
export function DropdownMenuSubTrigger({
  className,
  children,
  unavailable,
  reasonShown,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & MenuItemAvailability) {
  // Off with its reason (#2251), never off without one.
  const off = menuItemOff({ unavailable, reasonShown });
  return (
    <DropdownMenuPrimitive.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      {...props}
      {...off}
      className={cn(menuStyles.item, menuStyles.subTrigger, off.className, className)}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </DropdownMenuPrimitive.SubTrigger>
  );
}

/** The open submenu. */
export function DropdownMenuSubContent({
  className,
  collisionPadding,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.SubContent>) {
  const collision = useMenuCollision(collisionPadding);
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.SubContent
        data-slot="dropdown-menu-sub-content"
        collisionPadding={collision}
        className={cn(menuStyles.content, menuStyles.height.dropdownMenu, className)}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}
