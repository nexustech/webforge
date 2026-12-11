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
  menuPointWithin,
  reasonsShown,
  useMenuClearance,
  useMenuDialog,
} from "@webforge/editor-ui";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import { Fragment, useLayoutEffect, useState } from "react";
import { CommandLabel, commandItemProps, reasonOf } from "../shell/CommandLabel.js";
import { useCommand, useCommandRegistry } from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { Command } from "../shell/commands.js";

/**
 * The commands the element menu runs, in its order (1.35). They are the Edit menu's own, so an item
 * has the same label, shortcut, confirmations (D7) and undo step, and is off when its command is.
 */
export const ELEMENT_MENU_COMMANDS = {
  duplicate: COMMAND_IDS.duplicate,
  cut: COMMAND_IDS.cut,
  copy: COMMAND_IDS.copy,
  paste: COMMAND_IDS.paste,
  pasteLinked: COMMAND_IDS.pasteLinked,
  styleThis: COMMAND_IDS.styleThis,
  copyStyle: COMMAND_IDS.copyStyle,
  pasteStyle: COMMAND_IDS.pasteStyle,
  applyLookOnPage: COMMAND_IDS.applyLookOnPage,
  applyLookOnSite: COMMAND_IDS.applyLookOnSite,
  saveShared: COMMAND_IDS.saveSharedSection,
  detachShared: COMMAND_IDS.detachSharedSection,
  selectSimilar: COMMAND_IDS.selectSimilar,
  selectParent: COMMAND_IDS.selectParent,
  note: COMMAND_IDS.note,
  resolveNote: COMMAND_IDS.resolveNote,
  help: COMMAND_IDS.helpForElement,
  remove: COMMAND_IDS.delete,
} as const;

/** The gap between the point and the menu, on the side it opens to. */
const SIDE_OFFSET = 4;

/**
 * Where the menu opens from, when not from the point itself: lifted to the title bar's foot and
 * opening beside the pointer (#1713, #1771), or the point moved into the window (#1771).
 */
type Placement = { readonly at: MenuPoint; readonly side: "bottom" | "right" };

/**
 * A row of the menu: Rename, or a command, run at once or once the menu has closed (its dialog,
 * as *Style this…* and *Add Note…* open theirs). `separated` draws a separator above it.
 */
type Row =
  | { readonly kind: "rename"; readonly separated: false }
  | {
      readonly kind: "command";
      readonly command: Command;
      readonly separated: boolean;
      readonly viaDialog: boolean;
      readonly destructive: boolean;
    };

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
  readonly renameReason?: DisabledReasonText | undefined;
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

  // Why Rename is off, while it is: the reason given, or that the element isn't on the page (#2251).
  const renameOff =
    onRename === undefined ? (renameReason ?? reason("shell.disabled.notOnPage")) : undefined;
  // A group's commands that are registered, the first under a separator where `separated`.
  const group = (separated: boolean, commands: readonly (Command | undefined)[]): Row[] =>
    commands
      .filter((command) => command !== undefined)
      .map((command, index) => ({
        kind: "command",
        command,
        separated: separated && index === 0,
        viaDialog: command === styleThis || command === note,
        destructive: command === remove,
      }));
  const rows: readonly Row[] = [
    { kind: "rename", separated: false },
    ...group(false, [duplicate, shared, selectSimilar, selectParent]),
    ...group(true, clipboard),
    ...group(true, style),
    // A note (UX-17); Resolve Note only for one.
    ...group(note !== undefined, [note, resolveNote?.enabled === true ? resolveNote : undefined]),
    ...group(true, [help]),
    ...group(true, [remove]),
  ];
  // A run of rows off for one reason shows it once, under the last, as the app menu does (UR-13):
  // in Content mode, Paste and Paste as Linked Copy share the layout's lock.
  const shown = reasonsShown(
    rows,
    (row) => (row.kind === "rename" ? renameOff : reasonOf(row.command)),
    (row) => row.separated,
  );
  const draw = (row: Row, reasonShown: boolean) => {
    if (row.kind === "rename") {
      return (
        <DropdownMenuItem
          unavailable={renameOff}
          reasonShown={reasonShown}
          onSelect={() => {
            if (onRename !== undefined) menuDialog.choose(onRename);
          }}
        >
          <LabelWithReason name={t("layers.rename")} reason={renameOff} shown={reasonShown} />
        </DropdownMenuItem>
      );
    }
    const { command, viaDialog, destructive } = row;
    return (
      <DropdownMenuItem
        variant={destructive ? "destructive" : "default"}
        // Why it's off, under its name, as the app menu says (#1010, #1677).
        {...commandItemProps(command, reasonShown)}
        onSelect={() =>
          viaDialog
            ? menuDialog.choose(() => void registry.run(command.id))
            : void registry.run(command.id)
        }
      >
        <CommandLabel command={command} reasonShown={reasonShown} />
        {viaDialog || command.shortcut === undefined ? null : (
          <DropdownMenuShortcut>{formatShortcut(command.shortcut)}</DropdownMenuShortcut>
        )}
      </DropdownMenuItem>
    );
  };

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
    const { x, y } = menuPointWithin(at, clearance);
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
        {rows.map((row, index) => (
          <Fragment key={row.kind === "rename" ? "rename" : row.command.id}>
            {row.separated && <DropdownMenuSeparator />}
            {draw(row, shown[index] === true)}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
