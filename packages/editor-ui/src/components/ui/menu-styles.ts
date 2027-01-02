/**
 * A menu row, 24.5 px at the editor's 14 px rem: WCAG 2.2's 24 px target (LF-18, #1181), and
 * taller for a name that wraps to a second line (#1739, #3080). Shared with Command items, which
 * mark their state differently.
 */
// focus: shown by the row's highlight, which follows the focus (`data-[highlighted]`, `data-[selected]`)
const ROW =
  "relative flex min-h-7 cursor-default select-none items-center gap-2 rounded-sm px-2 py-0.5 text-sm outline-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";

/**
 * Class names shared by the two menu families (DropdownMenu, Menubar), so app menus, split
 * buttons and right-click menus look the same: 13 px text, 12 px shortcuts.
 */
export const menuStyles = {
  /**
   * An open menu or submenu. It scrolls when it doesn't fit, so its last item can always be
   * reached: in the smallest window, at any Text size (#1015). Each family adds its greatest size.
   * A word too long for the widest it can be breaks.
   */
  content:
    "z-50 min-w-40 [overflow-wrap:anywhere] overflow-x-hidden overflow-y-auto rounded-md border border-border-strong bg-popover p-1 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
  /**
   * Each family's greatest size, the room Radix finds within the window less the menu's collision padding
   * (`useMenuCollision`): below where a menu opens under its button or point, and the window's
   * whole height for a submenu, which opens to the side and moves up to fit (#2552). Its width too,
   * to the window's edge: Radix doesn't move or narrow a menu too wide for it, and Open Recent's
   * long names ran past the window at 150% text (#3080).
   */
  room: {
    dropdownMenu:
      "max-h-(--radix-dropdown-menu-content-available-height) max-w-(--radix-dropdown-menu-content-available-width)",
    menubar:
      "max-h-(--radix-menubar-content-available-height) max-w-(--radix-menubar-content-available-width)",
  },
  row: ROW,
  /**
   * A Radix menu item. Destructive items keep the normal text colour (red text would be too faint
   * on the popover) and turn red only when highlighted.
   */
  item: `${ROW} data-[disabled]:pointer-events-none data-[disabled]:text-disabled data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[variant=destructive]:data-[highlighted]:bg-destructive data-[variant=destructive]:data-[highlighted]:text-destructive-foreground`,
  /** Indents an item to line up with items that show a tick or dot. */
  inset: "pl-7",
  indicator: "pointer-events-none absolute left-2 flex size-4 items-center justify-center",
  label: "flex h-6 items-center px-2 text-xs font-medium text-muted-foreground",
  /**
   * Between a menu's groups. Its line keeps them apart; its margin is small, so View and Edit fit
   * a 640 px window with 24 px rows (#1181), and scroll by a row or two below that (#1015).
   */
  separator: "-mx-1 my-0.5 h-px bg-border",
  shortcut: "ml-auto shrink-0 pl-4 text-xs whitespace-nowrap tracking-wide text-muted-foreground",
  subTrigger: "data-[state=open]:bg-accent data-[state=open]:text-accent-foreground",
} as const;
