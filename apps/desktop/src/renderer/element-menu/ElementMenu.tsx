import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  formatShortcut,
  LabelWithReason,
  type MenuPoint,
  MenuPointTrigger,
  reasonRow,
  useMenuClearance,
  useMenuDialog,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useLayoutEffect, useState } from "react";
import { CommandLabel, reasonRowProps } from "../shell/CommandLabel.js";
import { useCommand, useCommandRegistry } from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { Command } from "../shell/commands.js";

/**
 * The commands the element menu runs, in its order (1.35). They are the Edit menu's own, so an item
 * has the same label, shortcut, confirmations (D7) and undo step, and is off when its command is.
 */
export const ELEMENT_MENU_COMMANDS = {
  duplicate: "edit.duplicate",
  cut: "edit.cut",
  copy: "edit.copy",
  paste: "edit.paste",
  pasteLinked: "edit.pasteLinked",
  styleThis: COMMAND_IDS.styleThis,
  copyStyle: "edit.copyStyle",
  pasteStyle: "edit.pasteStyle",
  applyLookOnPage: "edit.applyLookOnPage",
  applyLookOnSite: "edit.applyLookOnSite",
  saveShared: "edit.saveSharedSection",
  detachShared: "edit.detachSharedSection",
  selectSimilar: "edit.selectSimilar",
  selectParent: "edit.selectParent",
  note: COMMAND_IDS.note,
  resolveNote: COMMAND_IDS.resolveNote,
  help: COMMAND_IDS.helpForElement,
  remove: "edit.delete",
} as const;

/** The gap between the point and the menu, on the side it opens to. */
const SIDE_OFFSET = 4;

/**
 * Where the menu opens from, when not from the point itself: lifted to the title bar's foot and
 * opening beside the pointer (#1713, #1771), or the point moved into the window (#1771).
 */
type Placement = { readonly at: MenuPoint; readonly side: "bottom" | "right" };

/** Props of {@link ElementMenu}. */
export type ElementMenuProps = {
  /** Where the menu is open; closed while null. */
  readonly at: MenuPoint | null;
  readonly onClose: () => void;
  /**
   * Opens the rename dialog for the selected element, or undefined where it has no name to give
   * (not a layer). It is called once the menu has closed ({@link useMenuDialog}), so the dialog's
   * field keeps the focus; the menu keeps the function chosen, whatever it draws after closing.
   */
  readonly onRename: (() => void) | undefined;
  /** Why Rename is off, while `onRename` is undefined and there's a reason to give (#1677). */
  readonly renameReason?: string | undefined;
  /**
   * Puts the focus back where the menu was opened from (a row of Layers, the canvas) once it
   * closes without opening a dialog; the point it opens from can't take it.
   */
  readonly onCloseFocus?: () => void;
};

/**
 * The selected element's right-click menu (1.35, UX-24): the same on the canvas and in Layers.
 * Rename, Duplicate, Save as shared section (or Detach, for a linked copy), Select similar, Select
 * parent (SP-9); Cut,
 * Copy, Paste and Paste as Linked Copy (F-ED-23); Style this ‹kind›… (3.13a), Copy Style and Paste
 * Style (1.37), and Apply Look to Every… on this page or the site (2.27); Add or Edit Note… and
 * Resolve Note (UX-17); Help for This Element (5.4b); and Delete.
 * The element is selected before it opens, so each item acts on it.
 */
export function ElementMenu({
  at,
  onClose,
  onRename,
  renameReason,
  onCloseFocus,
}: ElementMenuProps) {
  const registry = useCommandRegistry();
  // Rename and Style this… open their dialogs as the other menus open theirs: once the menu has
  // closed.
  const menuDialog = useMenuDialog<() => void>((open) => open());
  const duplicate = useCommand(ELEMENT_MENU_COMMANDS.duplicate);
  const save = useCommand(ELEMENT_MENU_COMMANDS.saveShared);
  const detach = useCommand(ELEMENT_MENU_COMMANDS.detachShared);
  const remove = useCommand(ELEMENT_MENU_COMMANDS.remove);
  const selectSimilar = useCommand(ELEMENT_MENU_COMMANDS.selectSimilar);
  const selectParent = useCommand(ELEMENT_MENU_COMMANDS.selectParent);
  const cut = useCommand(ELEMENT_MENU_COMMANDS.cut);
  const copy = useCommand(ELEMENT_MENU_COMMANDS.copy);
  const paste = useCommand(ELEMENT_MENU_COMMANDS.paste);
  const pasteLinked = useCommand(ELEMENT_MENU_COMMANDS.pasteLinked);
  const clipboard = [cut, copy, paste, pasteLinked];
  const copyStyle = useCommand(ELEMENT_MENU_COMMANDS.copyStyle);
  const pasteStyle = useCommand(ELEMENT_MENU_COMMANDS.pasteStyle);
  const applyLookOnPage = useCommand(ELEMENT_MENU_COMMANDS.applyLookOnPage);
  const applyLookOnSite = useCommand(ELEMENT_MENU_COMMANDS.applyLookOnSite);
  const styleThis = useCommand(ELEMENT_MENU_COMMANDS.styleThis);
  const help = useCommand(ELEMENT_MENU_COMMANDS.help);
  const note = useCommand(ELEMENT_MENU_COMMANDS.note);
  const resolveNote = useCommand(ELEMENT_MENU_COMMANDS.resolveNote);
  const style = [styleThis, copyStyle, pasteStyle, applyLookOnPage, applyLookOnSite];
  // A linked copy can be detached; anything else can be saved, if it is a section.
  const shared = detach !== undefined && detach.enabled !== false ? detach : save;

  const item = (command: Command | undefined, destructive = false) =>
    command === undefined ? null : (
      <DropdownMenuItem
        variant={destructive ? "destructive" : "default"}
        disabled={command.enabled === false}
        // Why it's off, under its name, as the app menu says (#1010, #1677).
        {...reasonRowProps(command)}
        onSelect={() => void registry.run(command.id)}
      >
        <CommandLabel command={command} />
        {command.shortcut === undefined ? null : (
          <DropdownMenuShortcut>{formatShortcut(command.shortcut)}</DropdownMenuShortcut>
        )}
      </DropdownMenuItem>
    );

  // Where the menu opens: at the pointer, or, when its items need more room than there is above
  // or below the pointer, at the title bar's foot, so it has all the room below the bar (#1713).
  // Measured once it's laid out, before it's painted.
  const clearance = useMenuClearance();
  // The menu's box once Radix has mounted it, which can be a render after it opens.
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  useLayoutEffect(() => {
    const element = content;
    if (at === null || element === null) {
      setPlacement(null);
      return;
    }
    // The point in the window: the keyboard's (Shift+F10) is the element's foot and 16 px in from
    // its left edge, outside the window for a tall, wide or scrolled element (#1771).
    const x = Math.min(Math.max(at.x, 0), window.innerWidth);
    const y = Math.min(Math.max(at.y, clearance), window.innerHeight);
    // Its items' height, with its border, against the room Radix gives it on each side. Whole
    // pixels, so a side fits only with one to spare: at 125% one short by a fraction scrolled.
    const needed = element.scrollHeight + element.offsetHeight - element.clientHeight + 1;
    const below = window.innerHeight - y - SIDE_OFFSET;
    const above = y - SIDE_OFFSET - clearance;
    if (needed > below && needed > above) {
      // Beside the pointer, never under it (#1771): where `contextmenu` comes with the press
      // (macOS, Linux), a menu under the pointer runs the item it's let go over. Radix puts it on
      // the left where the right has no room, the same gap off the pointer.
      // Its top the gap below the bar, as an unlifted menu keeps from its point.
      setPlacement({ at: { x, y: clearance + SIDE_OFFSET }, side: "right" });
    } else {
      setPlacement(x === at.x && y === at.y ? null : { at: { x, y }, side: "bottom" });
    }
  }, [at, clearance, content]);

  return (
    <DropdownMenu
      open={at !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <MenuPointTrigger at={placement?.at ?? at} />
      {/* Named by its own label: the point it opens from has no name to lend it. */}
      <DropdownMenuContent
        ref={setContent}
        side={placement?.side ?? "bottom"}
        align="start"
        sideOffset={SIDE_OFFSET}
        aria-label={t("elementMenu.label")}
        aria-labelledby={undefined}
        onCloseAutoFocus={(event) => {
          menuDialog.onCloseAutoFocus(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          onCloseFocus?.();
        }}
      >
        <DropdownMenuItem
          disabled={onRename === undefined}
          {...reasonRow(onRename === undefined ? renameReason : undefined)}
          onSelect={() => {
            if (onRename !== undefined) menuDialog.choose(onRename);
          }}
        >
          <LabelWithReason
            name={t("layers.rename")}
            reason={onRename === undefined ? renameReason : undefined}
          />
        </DropdownMenuItem>
        {item(duplicate)}
        {item(shared)}
        {item(selectSimilar)}
        {item(selectParent)}
        {clipboard.every((command) => command === undefined) ? null : <DropdownMenuSeparator />}
        {item(cut)}
        {item(copy)}
        {item(paste)}
        {item(pasteLinked)}
        {style.every((command) => command === undefined) ? null : <DropdownMenuSeparator />}
        {styleThis === undefined ? null : (
          <DropdownMenuItem
            disabled={styleThis.enabled === false}
            {...reasonRowProps(styleThis)}
            onSelect={() => menuDialog.choose(() => void registry.run(styleThis.id))}
          >
            <CommandLabel command={styleThis} />
          </DropdownMenuItem>
        )}
        {item(copyStyle)}
        {item(pasteStyle)}
        {item(applyLookOnPage)}
        {item(applyLookOnSite)}
        {note === undefined ? null : <DropdownMenuSeparator />}
        {note === undefined ? null : (
          // A note (UX-17): its dialog opens once the menu has closed, as Style this… does.
          <DropdownMenuItem
            disabled={note.enabled === false}
            {...reasonRowProps(note)}
            onSelect={() => menuDialog.choose(() => void registry.run(note.id))}
          >
            <CommandLabel command={note} />
          </DropdownMenuItem>
        )}
        {resolveNote?.enabled === true ? item(resolveNote) : null}
        {help === undefined ? null : <DropdownMenuSeparator />}
        {item(help)}
        <DropdownMenuSeparator />
        {item(remove, true)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
