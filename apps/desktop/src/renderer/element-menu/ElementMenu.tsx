import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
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
import { type Command, formatShortcut } from "../shell/commands.js";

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
  // or below the pointer, at the title bar's foot, so it opens downwards and has all the room
  // below the bar (#1713). Measured once it's laid out, before it's painted.
  const clearance = useMenuClearance();
  // The menu's box once Radix has mounted it, which can be a render after it opens.
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [lifted, setLifted] = useState<MenuPoint | null>(null);
  useLayoutEffect(() => {
    const element = content;
    if (at === null || element === null) {
      setLifted(null);
      return;
    }
    // Its items' height, with its border, against the room Radix gives it on each side.
    const needed = element.scrollHeight + element.offsetHeight - element.clientHeight;
    const below = window.innerHeight - at.y - SIDE_OFFSET;
    const above = at.y - SIDE_OFFSET - clearance;
    const fitsNeither = needed > below && needed > above;
    setLifted(fitsNeither ? { x: at.x, y: clearance } : null);
  }, [at, clearance, content]);

  return (
    <DropdownMenu
      open={at !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <MenuPointTrigger at={lifted ?? at} />
      {/* Named by its own label: the point it opens from has no name to lend it. */}
      <DropdownMenuContent
        ref={setContent}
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
