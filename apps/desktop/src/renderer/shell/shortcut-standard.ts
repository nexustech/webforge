import type { MessageKey } from "@webforge/i18n";
import { COMMAND_IDS, type CommandId } from "./command-ids.js";

/**
 * The keyboard shortcut standard (F-ED-27, UI3): Bootstrap Studio's keys on Windows and macOS,
 * `Mod` being Ctrl on Windows and Cmd on macOS. Every command's keys come from here, not from the
 * area that registers it (the registry looks them up by id), so menus, tooltips, the command box
 * and the *Keyboard shortcuts* sheet can't disagree. Keys for commands that don't exist yet
 * (Preview, Publish, Save version, Paste as linked copy) are kept for them here.
 *
 * A key is `Mod+Alt+Shift+Name`, the name being `KeyboardEvent.key` (`ArrowUp`, `Backspace`, `/`)
 * or `Plus` for `+` and `Space` for a space. Symbols match whichever Shift their keyboard layout
 * needs (`?`, `Mod+0` on AZERTY).
 *
 * **A shortcut that can't work on Windows is left out there or gets an alternative** (product
 * owner, #290): `macKeys` and `windowsKeys` are keys of one platform only, and Windows' own keys
 * ({@link WINDOWS_RESERVED_KEYS}) are never a standard key there (a test checks).
 *
 * New `Mod+Alt` shortcuts: avoid letters whose key moves on other layouts, A, Q, Z and W on AZERTY,
 * Y and Z on QWERTZ. Keys match by `KeyboardEvent.key`, so such a shortcut moves across the
 * keyboard on those layouts, away from where a guide written for QWERTY says it is.
 */

/** Where the sheet lists a shortcut. */
export type ShortcutGroup = "site" | "edit" | "select" | "view" | "text" | "layers" | "editPanel";

/** The groups in the order the sheet shows them. */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  "site",
  "edit",
  "select",
  "view",
  "text",
  "layers",
  "editPanel",
];

/** A command's shortcut in the standard. */
export type StandardShortcut = {
  readonly group: ShortcutGroup;
  /**
   * Keys that run it. Menus show the first one the keyboard has: a Mac keyboard has no Delete
   * key, so Delete's own command shows Mod+Backspace there.
   */
  readonly keys: readonly string[];
  /** Keys on macOS only: their Windows twin is the system's (Ctrl+Esc opens the Start menu). */
  readonly macKeys?: readonly string[];
  /** Keys on Windows (and Linux) only: an alternative where the shared key may not reach the app. */
  readonly windowsKeys?: readonly string[];
  /**
   * The keys that are text's own too (Copy, Mod+K for a link, Mod+I for italic): they don't run
   * the command while focus is in editable text or text is selected, so the text gets them. `true`
   * for all of them.
   */
  readonly text?: true | readonly string[];
  /**
   * Its keys run it while a control has the focus too, as Mod keys do: function keys no control
   * types with, for Help and for moving between the window's parts (5.5).
   */
  readonly everywhere?: true;
};

/** The canvas's actions (1.12, 1.30, 1.31). Arrows and Mod+arrows are the caret's in text. */
const CANVAS: Readonly<Partial<Record<CommandId, StandardShortcut>>> = {
  [COMMAND_IDS.duplicate]: { group: "edit", keys: ["Mod+D"] },
  // Mod+Backspace deletes too, as Cmd+Delete does in a Mac's Finder (decision of 23 Oct 2026).
  [COMMAND_IDS.delete]: { group: "edit", keys: ["Delete", "Mod+Backspace"], text: true },
  // Ctrl+Alt+arrows rotate the screen on PCs whose Intel graphics driver has its hotkeys on (#290).
  [COMMAND_IDS.moveUp]: {
    group: "edit",
    keys: ["Mod+Alt+ArrowUp"],
    windowsKeys: ["Alt+ArrowUp"],
    text: true,
  },
  [COMMAND_IDS.moveDown]: {
    group: "edit",
    keys: ["Mod+Alt+ArrowDown"],
    windowsKeys: ["Alt+ArrowDown"],
    text: true,
  },
  [COMMAND_IDS.editText]: { group: "edit", keys: ["Enter"] },
  [COMMAND_IDS.clearText]: { group: "edit", keys: ["Backspace"] },
  [COMMAND_IDS.selectParent]: { group: "select", keys: ["Mod+ArrowUp"], text: true },
  [COMMAND_IDS.selectChild]: { group: "select", keys: ["Mod+ArrowDown"], text: true },
  [COMMAND_IDS.selectPreviousSibling]: { group: "select", keys: ["Mod+ArrowLeft"], text: true },
  [COMMAND_IDS.selectNextSibling]: { group: "select", keys: ["Mod+ArrowRight"], text: true },
  [COMMAND_IDS.selectPrevious]: { group: "select", keys: ["ArrowUp"] },
  [COMMAND_IDS.selectNext]: { group: "select", keys: ["ArrowDown"] },
};

/** Every command's shortcut, by command id. */
export const COMMAND_SHORTCUTS: Readonly<Partial<Record<CommandId, StandardShortcut>>> = {
  [COMMAND_IDS.newSite]: { group: "site", keys: ["Mod+N"] },
  [COMMAND_IDS.openSite]: { group: "site", keys: ["Mod+O"] },
  [COMMAND_IDS.preview]: { group: "site", keys: ["Mod+I"], text: true },
  [COMMAND_IDS.exportSite]: { group: "site", keys: ["Mod+E"] },
  [COMMAND_IDS.publish]: { group: "site", keys: ["Mod+U"], text: true },
  [COMMAND_IDS.saveVersion]: { group: "site", keys: ["Mod+Alt+S"] },
  // Settings, as most apps open theirs (LF-12): Ctrl+, on Windows, Cmd+, on a Mac.
  [COMMAND_IDS.settings]: { group: "site", keys: ["Mod+,"] },
  [COMMAND_IDS.undo]: { group: "edit", keys: ["Mod+Z"] },
  // Ctrl+Y as on Windows; the history's own keys take both everywhere (U4).
  [COMMAND_IDS.redo]: { group: "edit", keys: ["Mod+Shift+Z", "Mod+Y"] },
  [COMMAND_IDS.cut]: { group: "edit", keys: ["Mod+X"], text: true },
  [COMMAND_IDS.copy]: { group: "edit", keys: ["Mod+C"], text: true },
  [COMMAND_IDS.paste]: { group: "edit", keys: ["Mod+V"], text: true },
  [COMMAND_IDS.pasteLinked]: { group: "edit", keys: ["Mod+Shift+V"], text: true },
  [COMMAND_IDS.copyStyle]: { group: "edit", keys: ["Mod+Alt+C"] },
  [COMMAND_IDS.pasteStyle]: { group: "edit", keys: ["Mod+Alt+V"] },
  [COMMAND_IDS.toggleHidden]: { group: "edit", keys: ["Mod+/"], text: true },
  [COMMAND_IDS.rename]: { group: "edit", keys: ["F2"] },
  // As in every app that finds text (6.2). Replace has no key of its own: Cmd+H hides a Mac app.
  [COMMAND_IDS.findReplace]: { group: "edit", keys: ["Mod+F"] },
  ...CANVAS,
  // Mod+K was the command box's first key: kept, but in text it makes a link.
  [COMMAND_IDS.commandBox]: { group: "view", keys: ["Mod+P", "Mod+K"], text: ["Mod+K"] },
  [COMMAND_IDS.zoomIn]: { group: "view", keys: ["Mod+=", "Mod+Plus"] },
  [COMMAND_IDS.zoomOut]: { group: "view", keys: ["Mod+-"] },
  [COMMAND_IDS.zoomActual]: { group: "view", keys: ["Mod+0"] },
  [COMMAND_IDS.zoomFit]: { group: "view", keys: ["Mod+9"] },
  // The whole interface's zoom, as VS Code's Ctrl/Cmd + =, − and 0, which are the canvas's here:
  // with Alt (Option), matched by the key's place on a Mac, where Option changes the character.
  [COMMAND_IDS.interfaceZoomIn]: { group: "view", keys: ["Mod+Alt+=", "Mod+Alt+Plus"] },
  [COMMAND_IDS.interfaceZoomOut]: { group: "view", keys: ["Mod+Alt+-"] },
  [COMMAND_IDS.interfaceZoomReset]: { group: "view", keys: ["Mod+Alt+0"] },
  [COMMAND_IDS.desktopView]: { group: "view", keys: ["Mod+1"] },
  [COMMAND_IDS.tabletView]: { group: "view", keys: ["Mod+2"] },
  [COMMAND_IDS.mobileView]: { group: "view", keys: ["Mod+3"] },
  // The canvas's outlines and element names (#857). Product/06's map gives them Mod+Shift+' and
  // Mod+Alt+', as RapidWeaver Elements has them, but keys match by `KeyboardEvent.key`: Shift+'
  // types `"` on a US keyboard and `@` on a UK one, and Option+' types `æ` on a Mac, so neither
  // would ever match. O and N name what they show, and Mod+Shift leaves Ctrl+Alt to AltGr's
  // letters on Windows (ó, ń on a Polish keyboard).
  [COMMAND_IDS.showOutlines]: { group: "view", keys: ["Mod+Shift+O"] },
  [COMMAND_IDS.elementNames]: { group: "view", keys: ["Mod+Shift+N"] },
  [COMMAND_IDS.toggleLeftPanels]: { group: "view", keys: ["Mod+Alt+B"] },
  // The left column's with Shift (#1412). Asked of 42 Windows layouts with ToUnicodeEx (European,
  // Baltic, Greek, Turkish, Cyrillic, Canadian), Shift+AltGr+B types nothing on any, where AltGr+B
  // types `{` on Czech, Hungarian and Polish 214. Neither Windows nor macOS lists Ctrl+Alt+Shift+B
  // or Cmd+Option+Shift+B among its own shortcuts.
  [COMMAND_IDS.toggleRightPanels]: { group: "view", keys: ["Mod+Alt+Shift+B"] },
  [COMMAND_IDS.toggleDrawer]: { group: "view", keys: ["Mod+J"] },
  [COMMAND_IDS.shortcuts]: { group: "view", keys: ["?"] },
  // Between the window's parts, as in Office and VS Code (5.5).
  [COMMAND_IDS.nextRegion]: { group: "view", keys: ["F6"], everywhere: true },
  [COMMAND_IDS.previousRegion]: { group: "view", keys: ["Shift+F6"], everywhere: true },
  // The Help window (5.4b), as F1 opens help in most Windows apps.
  [COMMAND_IDS.help]: { group: "view", keys: ["F1"], everywhere: true },
};

/** A shortcut that isn't a command's: something else handles its keys, so only the sheet lists it. */
export type OtherShortcut = {
  readonly label: MessageKey;
  readonly group: ShortcutGroup;
  readonly keys: readonly string[];
  /** As {@link StandardShortcut.macKeys}. */
  readonly macKeys?: readonly string[];
  /** As {@link StandardShortcut.windowsKeys}. */
  readonly windowsKeys?: readonly string[];
};

/** The keys a shortcut has on this platform: its shared keys, then its own platform's. */
export function platformKeys(
  shortcut: Pick<StandardShortcut, "keys" | "macKeys" | "windowsKeys">,
  mac: boolean,
): readonly string[] {
  return [...shortcut.keys, ...((mac ? shortcut.macKeys : shortcut.windowsKeys) ?? [])];
}

/**
 * Keys Windows keeps for itself, in the standard's notation with `Mod` as Ctrl: Webforge never
 * receives them, or they do something else first. No standard key on Windows may be one (a test
 * checks); a new shortcut that needs one gets `macKeys` and an alternative in `windowsKeys`.
 * The Windows key's own combinations are left out: the standard has no key for it.
 */
export const WINDOWS_RESERVED_KEYS: readonly string[] = [
  // The Start menu, and the Task Manager.
  "Mod+Escape",
  "Mod+Shift+Escape",
  // Switching windows, the window menu, closing a window, and the security screen.
  "Alt+Tab",
  "Alt+Escape",
  "Alt+Space",
  "Alt+F4",
  "Mod+Alt+Delete",
];

/**
 * Keys handled outside the command registry: the main process saves on Mod+S (P2), the rich-text
 * editor takes the text keys, the Layers tree its own (WAI-ARIA's tree pattern), and the Edit panel
 * its option groups' (on the group or field that has the focus).
 */
export const OTHER_SHORTCUTS: readonly OtherShortcut[] = [
  { label: "shortcuts.saveNow", group: "site", keys: ["Mod+S"] },
  { label: "shortcuts.cancelDrag", group: "edit", keys: ["Escape"] },
  // Sonner's own key to the notices, past a dialog's focus trap too (#1528).
  { label: "shortcuts.notices", group: "edit", keys: ["Alt+T"] },
  { label: "shortcuts.bold", group: "text", keys: ["Mod+B"] },
  { label: "shortcuts.italic", group: "text", keys: ["Mod+I"] },
  { label: "shortcuts.underline", group: "text", keys: ["Mod+U"] },
  { label: "shortcuts.newLine", group: "text", keys: ["Shift+Enter"] },
  { label: "shortcuts.link", group: "text", keys: ["Mod+K"] },
  { label: "shortcuts.splitText", group: "text", keys: ["Alt+Enter"] },
  { label: "shortcuts.nonBreakingSpace", group: "text", keys: ["Shift+Space"] },
  // One action a row, as Editing has Move Up and Move Down, so no row has more than two keys; an
  // action that is also a command's has the command's name (#1410).
  { label: "shortcuts.layersPrevious", group: "layers", keys: ["ArrowUp"] },
  { label: "shortcuts.layersNext", group: "layers", keys: ["ArrowDown"] },
  { label: "shortcuts.layersOpen", group: "layers", keys: ["ArrowRight", "ArrowLeft"] },
  { label: "canvas.selectParent", group: "layers", keys: ["Mod+ArrowUp"] },
  { label: "canvas.selectChild", group: "layers", keys: ["Mod+ArrowDown"] },
  { label: "canvas.selectPreviousSibling", group: "layers", keys: ["Mod+ArrowLeft"] },
  { label: "canvas.selectNextSibling", group: "layers", keys: ["Mod+ArrowRight"] },
  // Alt+arrows were Layers' first keys and still move a layer on every platform, so they're
  // shared; on Windows they're also the alternative where Ctrl+Alt+arrows rotate the screen.
  { label: "canvas.moveUp.command", group: "layers", keys: ["Mod+Alt+ArrowUp", "Alt+ArrowUp"] },
  {
    label: "canvas.moveDown.command",
    group: "layers",
    keys: ["Mod+Alt+ArrowDown", "Alt+ArrowDown"],
  },
  // Held while dragging a layer (1.35), from before the press too (#271).
  { label: "shortcuts.layersCopy", group: "layers", keys: ["Mod"] },
  { label: "shortcuts.layersLinkedCopy", group: "layers", keys: ["Mod+Shift"] },
  { label: "shortcuts.layersRename", group: "layers", keys: ["F2"] },
  { label: "shortcuts.layersDelete", group: "layers", keys: ["Delete", "Backspace"] },
  // The Edit panel's option groups (1.36, UX-13): its own keys, on a group's title or in a field.
  { label: "shortcuts.toggleGroups", group: "editPanel", keys: ["Mod+Enter"] },
  // Cmd+Esc on a Mac only: Ctrl+Esc opens Windows' Start menu. There, the group's right-click menu
  // (Shift+F10 or the menu key) resets it, as everywhere (#290).
  { label: "shortcuts.resetOption", group: "editPanel", keys: [], macKeys: ["Mod+Escape"] },
];
