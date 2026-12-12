import { useRef } from "react";

/** What {@link useMenuDialog} gives a dropdown menu whose items open dialogs. */
export type MenuDialog<T> = {
  /**
   * Opens `dialog` once the menu has closed; call it from the menu item's `onSelect`. A choice made
   * while an earlier one still waits for its menu to close is ignored: within a menu's fade it's a
   * double-click or a slip, not a change of mind (#2397).
   */
  readonly choose: (dialog: T) => void;
  /**
   * The menu root's `onOpenChange`. Opening opens a dialog chosen and still waiting, at once: a
   * menu opened again while it fades out (#689) keeps its content on the page, so its close never
   * comes. The menu must not be modal (`modal={false}`), so it closes as the dialog takes the
   * focus. A menu opened by its `open` prop gets no `onOpenChange` from Radix: call it with `true`
   * from an effect on what opens it, as `PointMenu` does on its point.
   */
  readonly onOpenChange: (open: boolean) => void;
  /** The menu content's `onCloseAutoFocus`. */
  readonly onCloseAutoFocus: (event: Event) => void;
};

/** The two handlers of a {@link MenuDialog} a menu that opens dialogs is given (#2397). */
export type MenuDialogHandlers = Pick<MenuDialog<unknown>, "onOpenChange" | "onCloseAutoFocus">;

/**
 * Opens a dialog chosen from a dropdown menu once the menu has closed. Opened at once, the closing
 * menu takes focus back to its button after the dialog has put it in its field, so what the
 * person types goes nowhere. `open` opens the dialog.
 */
export function useMenuDialog<T>(open: (dialog: T) => void): MenuDialog<T> {
  const pending = useRef<{ readonly dialog: T } | null>(null);
  const take = () => {
    const waiting = pending.current;
    pending.current = null;
    return waiting;
  };
  return {
    choose: (dialog) => {
      if (pending.current === null) pending.current = { dialog };
    },
    onOpenChange: (opening) => {
      const waiting = opening ? take() : null;
      if (waiting !== null) open(waiting.dialog);
    },
    onCloseAutoFocus: (event) => {
      const next = take();
      if (next !== null) {
        event.preventDefault();
        open(next.dialog);
      }
    },
  };
}
