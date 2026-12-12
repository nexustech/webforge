import type { DisabledReasonText } from "@webforge/i18n";
import { EllipsisIcon } from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { cn } from "../../lib/cn.js";
import type { MenuDialogHandlers } from "../form/use-menu-dialog.js";
import { Button } from "./button.js";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "./dropdown-menu.js";

/** Where a menu opens, in the window's coordinates. */
export type MenuPoint = { readonly x: number; readonly y: number };

/**
 * Where a right-click menu opens: at the pointer, or, from the keyboard (Shift+F10, the Menu key),
 * where there is no pointer, below the start of the row it was asked for on.
 *
 * The keyboard's `contextmenu` has `button` −1 in Electron (its point is the mouse's last, and its
 * `pointerType` still "mouse"), or no point at all on some systems. A pointer's has a button of its
 * own: 2 for a right-click, and 0 for macOS's Ctrl+click, which once opened at the row's start, so
 * possibly under the pointer, where letting go runs the item there (#1792, #1771).
 */
export function menuPointOf(event: MouseEvent<Element>): MenuPoint {
  const keyboard = event.button < 0 || (event.clientX === 0 && event.clientY === 0);
  if (!keyboard) return { x: event.clientX, y: event.clientY };
  const box = event.currentTarget.getBoundingClientRect();
  return { x: box.left + 16, y: box.bottom };
}

/**
 * `at` kept within the window and below its title bar, `clearance` from its top: a point the
 * keyboard or the canvas gives can be past them (#1771, #1830).
 */
export function menuPointWithin(at: MenuPoint, clearance: number): MenuPoint {
  return {
    x: Math.min(Math.max(at.x, 0), window.innerWidth),
    y: Math.min(Math.max(at.y, clearance), window.innerHeight),
  };
}

/**
 * The trigger of a menu opened at a point rather than from a button: a right-click's menu. It goes
 * inside the menu's `DropdownMenu`; the menu opens from `at`. With a `size`, from the box of that
 * size at `at` instead, so a menu that flips to the other side for room still never covers it (a
 * spacing grip's picker, #1830).
 */
export function MenuPointTrigger({
  at,
  size,
}: {
  readonly at: MenuPoint | null;
  readonly size?: { readonly width: number; readonly height: number } | undefined;
}) {
  return (
    <DropdownMenuTrigger asChild>
      {/* The point the menu opens from: the pointer, or the row it was opened for. */}
      <span
        aria-hidden
        className="pointer-events-none fixed size-0"
        style={{ left: at?.x ?? 0, top: at?.y ?? 0, width: size?.width, height: size?.height }}
      />
    </DropdownMenuTrigger>
  );
}

/**
 * A control on a row that is always there but quiet until wanted (#1446): its icon muted at rest,
 * which holds 4.5:1 on the panels, and full strength while its row (the nearest `group`) is
 * hovered or holds the focus, and while it is hovered, focused or open. Use these classes for any
 * such control rather than hiding it until hovered, which leaves people who don't point at the row
 * never knowing it is there.
 */
export const QUIET_CONTROL_CLASSES =
  "text-muted-foreground group-hover:text-foreground group-focus-within:text-foreground hover:text-foreground focus-visible:text-foreground data-[state=open]:text-foreground";

/** One row's right-click menu, from {@link useRowMenus}: for the row and its {@link RowActions}. */
export type RowMenu = {
  /** The row's `onContextMenu`: opens its menu at the pointer, or below it from the keyboard. */
  readonly onContextMenu: (event: MouseEvent<Element>) => void;
  /** Where the row's right-click menu is open; null while it's closed. */
  readonly at: MenuPoint | null;
  readonly close: () => void;
  /** Gives the focus back to what had it as the menu opened (the row, or its button). */
  readonly restoreFocus: () => void;
};

/** A list's right-click menus, one open at a time: `of(key)` is the row `key`'s. */
export type RowMenus = { readonly of: (key: string) => RowMenu };

/**
 * The right-click menus of a list's rows (#1446), kept by the list, as its rows are drawn in a
 * loop: give each row `of(key).onContextMenu`, and its {@link RowActions} `of(key)`.
 */
export function useRowMenus(): RowMenus {
  const [open, setOpen] = useState<{ readonly key: string; readonly at: MenuPoint } | null>(null);
  // What had the focus as it opened: a right-click focuses the row's control, Shift+F10 is on it.
  const opener = useRef<Element | null>(null);
  return {
    of: (key) => ({
      onContextMenu: (event) => {
        event.preventDefault();
        // The innermost row's menu: not also a row's around it, such as a blog's around its posts.
        event.stopPropagation();
        opener.current = document.activeElement;
        setOpen({ key, at: menuPointOf(event) });
      },
      at: open?.key === key ? open.at : null,
      close: () => setOpen(null),
      restoreFocus: () => {
        const element = opener.current;
        opener.current = null;
        if (element instanceof HTMLElement) element.focus();
      },
    }),
  };
}

/**
 * A menu's items, drawn by calling `render` only once the menu's content is mounted, as it opens:
 * a list of rows doesn't build every row's items on each render.
 */
function RowItems({ render }: { readonly render: () => ReactNode }) {
  return render();
}

/** Props of {@link RowActions}. */
export type RowActionsProps = {
  /** The button's name and tooltip, such as "Actions for “About”". */
  readonly label: string;
  /**
   * The menu's items (`DropdownMenuItem`s and the like), the same from the button and from a
   * right-click on the row. Called only while one of them is open.
   */
  readonly items: () => ReactNode;
  /** The row's right-click menu, from {@link useRowMenus}; without it, only the button opens one. */
  readonly menu?: RowMenu;
  /**
   * A {@link useMenuDialog}'s, for items opening dialogs: the "…" menu reports its opening, and both
   * menus their close (#2397).
   */
  readonly menuDialog?: MenuDialogHandlers;
  /** Why its button is off, while it is (UR-11, #2187); it stays in the keyboard's reach. */
  readonly unavailable?: false | DisabledReasonText;
  /** Where the button sits on its row; by default at the row's top right corner. */
  readonly className?: string;
};

/**
 * A row's "…" button and its menu (#1446): Pages, the Menu panel, Version History. The button is
 * always shown ({@link QUIET_CONTROL_CLASSES}), and a right-click on the row (or Shift+F10 on it)
 * opens the same items at the pointer. The row needs the `group` class and `menu.onContextMenu`.
 */
export function RowActions({
  label,
  items,
  menu,
  menuDialog,
  unavailable,
  className = "absolute top-0 right-0.5",
}: RowActionsProps) {
  const onCloseAutoFocus = menuDialog?.onCloseAutoFocus;
  return (
    // Placed by a wrapper: an unavailable button has a tooltip's wrapper, which would sit in the
    // row's flow under an absolute button.
    <span className={cn("flex", className)}>
      {/* Not modal: a modal menu hides the rest of the window from screen readers while its
          buttons stay focusable (axe: aria-hidden-focus), and a row's small menu needs no trap. */}
      <DropdownMenu
        modal={false}
        {...(menuDialog === undefined ? {} : { onOpenChange: menuDialog.onOpenChange })}
      >
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            tooltip={label}
            {...(unavailable === undefined ? {} : { unavailable })}
            className={QUIET_CONTROL_CLASSES}
          >
            <EllipsisIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" onCloseAutoFocus={onCloseAutoFocus}>
          <RowItems render={items} />
        </DropdownMenuContent>
      </DropdownMenu>
      {menu !== undefined && (
        // Named as its button is: the point it opens from has no name to lend it.
        <PointMenu
          menu={menu}
          label={label}
          items={items}
          {...(menuDialog === undefined ? {} : { menuDialog })}
        />
      )}
    </span>
  );
}

/** Props of {@link PointMenu}. */
export type PointMenuProps = {
  /** Its opener, from {@link useRowMenus}: the thing right-clicked gets `menu.onContextMenu`. */
  readonly menu: RowMenu;
  /** The menu's name: the point it opens from has none to lend it. */
  readonly label: string;
  /** Its items, called only while it's open. */
  readonly items: () => ReactNode;
  /**
   * A {@link useMenuDialog}'s, for items opening dialogs: each opening, a new point, is reported,
   * as Radix reports none for a menu opened by its `open` prop, and so is the close (#2397).
   */
  readonly menuDialog?: MenuDialogHandlers;
};

/**
 * Whether something took the focus as the menu closed: a field clicked, another menu's button.
 * When it closes from inside (an item chosen, Escape), its content has gone by now, and the focus
 * with it, to the page's body: nothing else has it (#1975).
 */
function focusTaken(event: Event): boolean {
  const content = event.currentTarget;
  const document = (content instanceof Node ? content.ownerDocument : null) ?? globalThis.document;
  const active = document.activeElement;
  return (
    active !== null &&
    active !== document.body &&
    !(content instanceof Node && content.contains(active))
  );
}

/**
 * The right-click menu of something with no "…" button (#1975): the Add panel's items, the Edit
 * panel's groups and fields. It opens at the pointer, or below the thing from the keyboard
 * (Shift+F10, the Menu key), as a `DropdownMenu`, so it closes as every other menu does
 * (`useMenuClosing`, #689). It gives the focus back to what had it, unless a press or the focus
 * outside closed it, which keeps the focus where it went. A row with a "…" button uses
 * {@link RowActions}, which draws this for its right-click.
 */
export function PointMenu({ menu, label, items, menuDialog }: PointMenuProps) {
  const opened = useEffectEvent(() => menuDialog?.onOpenChange(true));
  useEffect(() => {
    if (menu.at !== null) opened();
  }, [menu.at]);
  return (
    <DropdownMenu
      modal={false}
      open={menu.at !== null}
      onOpenChange={(open) => {
        if (!open) menu.close();
      }}
    >
      <MenuPointTrigger at={menu.at} />
      <DropdownMenuContent
        align="start"
        aria-label={label}
        aria-labelledby={undefined}
        onCloseAutoFocus={(event) => {
          menuDialog?.onCloseAutoFocus(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          // Closed by a press or the focus elsewhere, which keeps it: a field clicked, or another
          // menu's button, whose menu would close as the focus left it (#1975).
          if (focusTaken(event)) return;
          menu.restoreFocus();
        }}
      >
        <RowItems render={items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
