import { isMac, parseShortcut, withKeys } from "@webforge/editor-ui";
import { type DisabledReasonText, reason } from "@webforge/i18n";
import { emitter } from "@webforge/model/emitter";
import { usageCommandOf } from "../../shared/usage.js";
import { reportFailure } from "../log.js";
import { recordUsage } from "../usage.js";
import type { CommandId } from "./command-ids.js";
import { COMMAND_SHORTCUTS, platformKeys, type StandardShortcut } from "./shortcut-standard.js";

/**
 * The command registry: every action the title bar, the app menu, the command box and keyboard
 * shortcuts offer. Areas contribute commands with {@link CommandRegistry.register} instead of
 * editing the shell, so Undo, Export or Add page reach every surface the same way. Their keys come
 * from the shortcut standard (F-ED-27, `shortcut-standard.ts`), by command id.
 */

/**
 * The app menu a command appears in. Site holds what sets up the whole site: its settings, its
 * theme and its stylesheet (#1016).
 */
export type MenuId = "file" | "edit" | "view" | "site" | "help";

/**
 * The command palette's group for a command that isn't one of the app's own (F-ED-26, UX-11):
 * a page to go to, a section or element to add, or a help page to read (5.4b).
 */
export type PaletteGroup = "pages" | "add" | "help";

/**
 * Whether a command can run (#1010, #2187): it can, or it can't and says why. There's no off
 * without a reason, so one doesn't compile. {@link availability} gives either from a reason.
 */
export type Availability =
  | {
      /** Defaults to true. */
      readonly enabled?: true;
      readonly disabledReason?: undefined;
    }
  | {
      /** Shown, but it can't run. */
      readonly enabled: false;
      /**
       * Why, already translated (#1010): "Nothing to undo". The title bar's tooltip, the menus
       * and the command box show it.
       */
      readonly disabledReason: DisabledReasonText;
    };

/** One action. `label` is already translated (`t()`). */
export type Command = CommandFields & Availability;

/** Everything a {@link Command} is but whether it can run. */
type CommandFields = {
  /** Unique, dotted (`edit.undo`, `site.export`): one of `COMMAND_IDS`, or a family's (#2002). */
  readonly id: CommandId;
  readonly label: string;
  /** The app menu to list it in; commands without one are in the command box only. */
  readonly menu?: MenuId;
  /**
   * The key menus and the command box show, such as `Mod+Shift+Z` (`Mod` is Cmd on macOS, Ctrl
   * elsewhere): the first of the standard's keys this keyboard has. Set by the registry.
   */
  readonly shortcut?: string;
  /** More keys that run it, from the standard: Mod+K for the palette, Mod+Y to redo. */
  readonly extraShortcuts?: readonly string[];
  /**
   * The keys that are text's own too (Copy, Cut, Paste): they don't run the command while focus is
   * in editable text or some text is selected, so the text gets them. From the standard.
   */
  readonly textKeys?: readonly string[];
  /**
   * Whether its keys run it while a control has the focus (a field, a button, a menu bar), as Mod
   * keys do: F1 for Help and F6 between the window's parts, which no control types (5.5). From the
   * standard.
   */
  readonly everywhere?: boolean;
  /**
   * Its label with what it acts on, already translated, where that's more than the label: Undo's
   * "Undo Edited Heading text" (#1011, #1739). The title bar's tooltip, the menus (the title
   * bar's and macOS's) and the command box show it; the title bar's button keeps `label` as its
   * name, as the words it shows.
   */
  readonly fullLabel?: string | undefined;
  /**
   * How things stand, already translated, for its title-bar button to show in place of a name
   * (#1009): Site Check's "5 to fix · 13 tips". Its tooltip and its name for a screen reader
   * give the label first ("Site Check: 5 to fix · 13 tips").
   */
  readonly status?: string | undefined;
  /**
   * The part of {@link status} that most needs doing, for a narrow title bar to show in its place
   * (#1166): Site Check's "5 to fix". Its tooltip and name keep the whole status.
   */
  readonly shortStatus?: string | undefined;
  /**
   * Whether what the command shows or hides is shown, for a menu that lists it as a checkbox: the
   * title bar's Panels menu, its columns and bottom panel (#1195).
   */
  readonly checked?: boolean | undefined;
  /**
   * Left out of the menus and the command box while there's nothing it could do, its keys still
   * running it: Reset Interface Zoom at 100% (#2187; product owner, 9 Dec 2026, "Hide Reset at
   * 100%"). For a command that only puts something back; anything else is off with a reason.
   */
  readonly hidden?: boolean | undefined;
  /**
   * The title-bar button whose caret menu lists it, by that button's command id (LF-13): Export's
   * caret for a ZIP export, say. A button shows its caret only while some command names it.
   */
  readonly more?: CommandId;
  /**
   * The submenu that lists it, by the id of the menu item that opens it (3.18): File › Open
   * Recent's sites, say. It is listed there, not in a menu of its own. A command that some command
   * names here opens that submenu: its own `run` is never called, and the command box leaves it
   * out.
   */
  readonly submenu?: CommandId;
  /** Drawn after a separator in its submenu: Clear Recent at Open Recent's foot (3.18). */
  readonly separated?: boolean;
  /** The palette's group for it; the app's own commands when left out. */
  readonly palette?: PaletteGroup;
  /**
   * Its name in the command box, when its menu's isn't enough there: a submenu's item named by
   * its submenu too ("Open Recent: Rosa's Bakery", 3.18). `label` when left out.
   */
  readonly paletteLabel?: string;
  /** More words the palette finds it by (a page's file name, a component's category). */
  readonly keywords?: readonly string[];
  readonly run: () => void | Promise<void>;
};

/** An item of a menu: its command and, when it opens a submenu, the commands that lists (3.18). */
/**
 * The item that opens one of a menu's own submenus (Edit › Style, #1016): it runs nothing, and its
 * id names the submenu, never a command, so no registry can be asked to run it.
 */
export type SubmenuOpener = Omit<CommandFields, "id"> &
  Availability & { readonly id: `menu.${string}` };

/** What a menu's item draws: a command, or the item that opens a submenu of the menu's own. */
export type MenuCommand = Command | SubmenuOpener;

/** Whether `command` opens a submenu of a menu's own rather than being a command. */
export const isSubmenuOpener = (command: MenuCommand): command is SubmenuOpener =>
  command.id.startsWith("menu.");

export type MenuEntry = {
  readonly command: MenuCommand;
  readonly submenu: readonly Command[];
};

/**
 * The items of a menu: the commands `inMenu` takes, but none listed in a submenu, each with the
 * commands of the submenu it opens (none for most), all in registration order.
 */
export function menuEntries(
  commands: readonly Command[],
  inMenu: (command: Command) => boolean,
): MenuEntry[] {
  // A hidden one is in no menu (#2187), the title bar's or macOS's.
  const submenus = Map.groupBy(
    commands.filter((command) => command.hidden !== true && command.submenu !== undefined),
    (command) => command.submenu,
  );
  return commands
    .filter(
      (command) => command.hidden !== true && command.submenu === undefined && inMenu(command),
    )
    .map((command) => ({ command, submenu: submenus.get(command.id) ?? [] }));
}

/** The ids of the commands that open a submenu (3.18): some command names them as its `submenu`. */
export function submenuOpeners(commands: readonly Command[]): ReadonlySet<CommandId> {
  return new Set(commands.flatMap((command) => command.submenu ?? []));
}

/** A command's keys: its shortcut, then any others. */
const keysOf = (command: Command): readonly string[] => [
  ...(command.shortcut === undefined ? [] : [command.shortcut]),
  ...(command.extraShortcuts ?? []),
];

/**
 * A command as an area registers it: its keys come from the shortcut standard, never from the
 * area, so they can't differ between the menus, the command box and the sheet.
 */
export type CommandSpec = Omit<
  CommandFields,
  "shortcut" | "extraShortcuts" | "textKeys" | "everywhere"
> &
  Availability & {
    readonly shortcut?: never;
    readonly extraShortcuts?: never;
    readonly textKeys?: never;
    readonly everywhere?: never;
  };

/** What a registered command's owner may change later, such as Undo becoming available. */
type CommandChanges = Partial<
  Pick<CommandFields, "label" | "fullLabel" | "status" | "shortStatus" | "checked" | "hidden">
> &
  Availability;

/**
 * A command's `enabled` and `disabledReason` (#1010): disabled with `reason` when there is one,
 * else enabled, with no reason left over from before.
 */
export function availability(reason: DisabledReasonText | undefined): Availability {
  return reason === undefined
    ? { enabled: true, disabledReason: undefined }
    : { enabled: false, disabledReason: reason };
}

/**
 * A command's availability from its registration until its owner's first `update` says how
 * things stand: off, as with nothing selected (#2187). For a command that acts on the selection.
 */
export function untilFirstUpdate(): Availability {
  return availability(reason("shell.disabled.noSelection"));
}

/** The registry; one per window. */
export type CommandRegistry = {
  /**
   * Adds a command, with its keys from the standard, and returns a function that removes it. Ids
   * must be unique.
   */
  register(command: CommandSpec): () => void;
  /** Changes a registered command; ignored if it isn't registered. */
  update(id: CommandId, changes: CommandChanges): void;
  /** Runs a command if it is registered and enabled, and not paused; returns whether it ran. */
  run(id: CommandId): boolean;
  /**
   * Stops every command from running, from any surface, until the returned function is called:
   * while a question about the whole site is open (D7). Pauses nest.
   */
  pause(): () => void;
  /** The registered commands, in registration order. Stable until something changes. */
  list(): readonly Command[];
  get(id: CommandId): Command | undefined;
  /** Calls `listener` after every change; returns a function that stops it. */
  subscribe(listener: () => void): () => void;
};

/**
 * This platform's keys of `standard`, the one shown first: the first this keyboard has. This
 * platform's only (#290): a Mac's Cmd+Esc is no key on Windows, Windows' Alt+arrows none on a Mac.
 */
function shownFirst(standard: StandardShortcut, mac: boolean): readonly string[] {
  const keys = platformKeys(standard, mac);
  return [
    ...keys.filter((key) => onKeyboard(key, mac)),
    ...keys.filter((key) => !onKeyboard(key, mac)),
  ];
}

/**
 * `label` with the shortcut the standard gives command `id`, as a tooltip shows it: "Zoom In
 * (Ctrl+=)". For a control that does what a command does without running it (the canvas
 * toolbar's, #1011); just `label` when the command has none.
 */
export function withShortcut(label: string, id: CommandId, mac = isMac()): string {
  const standard = COMMAND_SHORTCUTS[id];
  const [shown] = standard === undefined ? [] : shownFirst(standard, mac);
  return withKeys(label, shown, mac);
}

/** `command` with its keys from `standard`, the shown one first: the first this keyboard has. */
function withStandardKeys(
  command: CommandSpec,
  standard: StandardShortcut | undefined,
  mac: boolean,
): Command {
  if (standard === undefined) {
    return command;
  }
  const keys = platformKeys(standard, mac);
  const [shown, ...others] = shownFirst(standard, mac);
  const text = standard.text === true ? keys : (standard.text ?? []);
  return {
    ...command,
    ...(shown === undefined ? {} : { shortcut: shown }),
    ...(others.length === 0 ? {} : { extraShortcuts: others }),
    ...(text.length === 0 ? {} : { textKeys: text }),
    ...(standard.everywhere === true ? { everywhere: true } : {}),
  };
}

/**
 * Creates an empty registry. Commands take their keys from `shortcuts` (the standard), showing
 * the ones a Mac keyboard has when `mac`.
 */
export function createCommandRegistry({
  shortcuts = COMMAND_SHORTCUTS,
  mac = isMac(),
}: {
  readonly shortcuts?: Readonly<Partial<Record<CommandId, StandardShortcut>>>;
  readonly mac?: boolean;
} = {}): CommandRegistry {
  const commands = new Map<string, Command>();
  /** Who registered each id, so a stale unregister can't remove a later registration. */
  const owners = new Map<string, object>();
  const listeners = emitter();
  let snapshot: readonly Command[] = [];
  let pauses = 0;

  const changed = () => {
    snapshot = [...commands.values()];
    listeners.emit();
  };

  return {
    register(spec) {
      if (commands.has(spec.id)) {
        throw new Error(`Command "${spec.id}" is already registered`);
      }
      const command = withStandardKeys(spec, shortcuts[spec.id], mac);
      const owner = {};
      commands.set(command.id, command);
      owners.set(command.id, owner);
      changed();
      return () => {
        if (owners.get(command.id) === owner) {
          commands.delete(command.id);
          owners.delete(command.id);
          changed();
        }
      };
    },
    update(id, changes) {
      const command = commands.get(id);
      if (command === undefined) {
        return;
      }
      // Its availability changes whole, or not at all: on drops the reason, off brings its own
      // (#2187), and a change without either keeps the command's.
      const state =
        changes.enabled === undefined
          ? { enabled: command.enabled, disabledReason: command.disabledReason }
          : availability(changes.disabledReason);
      // Whole, as `state` comes last; TS can't follow the unions' spread.
      const next = { ...command, ...changes, ...state } as Command;
      if (
        next.label === command.label &&
        next.enabled === command.enabled &&
        next.disabledReason === command.disabledReason &&
        next.fullLabel === command.fullLabel &&
        next.status === command.status &&
        next.shortStatus === command.shortStatus &&
        next.checked === command.checked &&
        next.hidden === command.hidden
      ) {
        return;
      }
      commands.set(id, next);
      changed();
    },
    run(id) {
      const command = commands.get(id);
      if (command === undefined || command.enabled === false || pauses > 0) {
        return false;
      }
      // Counted in the usage summary by its listed name (5.40); a site's id in it never is.
      const counted = usageCommandOf(id);
      if (counted !== undefined) recordUsage({ kind: "command", id: counted });
      const result = command.run();
      if (result instanceof Promise) {
        result.catch((error: unknown) => {
          reportFailure(`command.${id}`, error);
        });
      }
      return true;
    },
    pause() {
      pauses++;
      let resumed = false;
      return () => {
        if (!resumed) {
          resumed = true;
          pauses--;
        }
      };
    },
    list: () => snapshot,
    get: (id) => commands.get(id),
    subscribe(listener) {
      return listeners.add(listener);
    },
  };
}

type KeyInfo = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"> &
  Partial<Pick<KeyboardEvent, "code">>;

/**
 * The letter (or digit, `=` or `-`) a key press with Alt is for. On a Mac, Option changes the
 * character (⌥B types `∫`, ⌥0 `º`, ⌥= `≠`), so a shortcut with Alt matches the key's place (`KeyB`,
 * `Digit0`, `Equal`) when the character isn't the one it names.
 */
function letterOf(event: KeyInfo): string {
  const key = event.key.toLowerCase();
  if (!event.altKey || /^[a-z0-9=-]$/.test(key)) return key;
  return ownCharacter(event.code ?? "") ?? key;
}

/**
 * Whether `key` is a symbol or a digit: which Shift it needs depends on the keyboard layout (`?` is
 * Shift+/ in the US, `0` Shift+à on AZERTY), so its shortcuts match with or without Shift.
 */
const isSymbol = (key: string) => key.length === 1 && key.toLowerCase() === key.toUpperCase();

/** Whether a key press matches `shortcut`, using Cmd on macOS and Ctrl elsewhere for `Mod`. */
export function matchesShortcut(event: KeyInfo, shortcut: string, mac = isMac()): boolean {
  const parsed = parseShortcut(shortcut);
  const mod = mac ? event.metaKey : event.ctrlKey;
  const otherMod = mac ? event.ctrlKey : event.metaKey;
  return (
    (event.key.toLowerCase() === parsed.key || letterOf(event) === parsed.key) &&
    mod === parsed.mod &&
    !otherMod &&
    (event.shiftKey === parsed.shift || (isSymbol(parsed.key) && !parsed.shift)) &&
    event.altKey === parsed.alt
  );
}

/**
 * Whether a keyboard has the keys of `shortcut`: a Mac keyboard has no Delete key (fn+Backspace
 * makes one), so Delete's command shows Mod+Backspace there.
 */
export function onKeyboard(shortcut: string, mac = isMac()): boolean {
  return !(mac && parseShortcut(shortcut).key === "delete");
}

/** Keys as Electron's accelerators name them, where they differ from ours. */
const ACCELERATOR_KEYS: Readonly<Record<string, string>> = {
  arrowup: "Up",
  arrowdown: "Down",
  arrowleft: "Left",
  arrowright: "Right",
  " ": "Space",
  "+": "Plus",
};

/**
 * A shortcut as Electron's menus take it (`CmdOrCtrl+Shift+Z`), for macOS's menu bar to show it
 * (LF-13).
 */
export function electronAccelerator(shortcut: string): string {
  const { key, mod, shift, alt } = parseShortcut(shortcut);
  const name =
    ACCELERATOR_KEYS[key] ??
    (key.length <= 1 ? key.toUpperCase() : key[0]?.toUpperCase() + key.slice(1));
  return [mod && "CmdOrCtrl", alt && "Alt", shift && "Shift", name].filter(Boolean).join("+");
}

/** Tags that use plain keys (arrows, Delete) themselves. */
const CONTROL_TAGS: ReadonlySet<string> = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"]);

/** Roles of widgets that use plain keys themselves (lists, trees, menus, sliders, …). */
const CONTROL_ROLES: ReadonlySet<string> = new Set([
  "button",
  "checkbox",
  "combobox",
  "grid",
  "link",
  "listbox",
  "menu",
  "menubar",
  "menuitem",
  "option",
  "radio",
  "radiogroup",
  "scrollbar",
  "separator",
  "slider",
  "spinbutton",
  "switch",
  "tab",
  "tablist",
  "textbox",
  "tree",
  "treeitem",
]);

/**
 * Open modal dialogs and menus, which own the keys while they're open: not one closing, still in
 * the page for its animation a moment after its answer (#425 review).
 */
const MODAL = ['[role="dialog"][aria-modal="true"]', '[role="alertdialog"]', '[role="menu"]']
  .map((selector) => `${selector}:not([data-state="closed"])`)
  .join(", ");

/**
 * Whether a dialog or a menu has the keys: `target` is inside one, or the editor window `doc` has
 * a modal dialog or a menu open (a key pressed in the canvas while one is open counts too).
 * Duck-typed, as in {@link isFocusedControl}.
 */
function isInDialog(target: EventTarget | null, doc: Pick<Document, "querySelector">): boolean {
  const element = target as { closest?: (selector: string) => unknown } | null;
  return (
    element?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"]') != null ||
    hasModalOpen(doc)
  );
}

/** Whether the editor window `doc` has a modal dialog or a menu open, which owns the keys. */
export function hasModalOpen(doc: Pick<Document, "querySelector">): boolean {
  return doc.querySelector(MODAL) !== null;
}

/**
 * Whether a key press goes to a control that uses plain keys itself: a field, editable text, a
 * button, a list, a menu or a slider. A focused element that is only selectable (such as the
 * canvas's selected element) isn't one. Duck-typed, because a key pressed in the canvas iframe comes
 * from another window, where `instanceof` fails.
 */
function isFocusedControl(target: EventTarget | null): boolean {
  const element = target as {
    isContentEditable?: boolean;
    tagName?: string;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  } | null;
  // Anything inside an open dialog: the page behind it must not change.
  if (element?.closest?.('[role="dialog"], [role="alertdialog"]') != null) {
    return true;
  }
  // A draggable item (the canvas's elements, dnd-kit's role="button") takes arrows only while it
  // is being dragged with the keyboard, which then stops them first.
  if (element?.getAttribute?.("aria-roledescription") === "draggable") {
    return false;
  }
  return (
    element?.isContentEditable === true ||
    CONTROL_TAGS.has(element?.tagName ?? "") ||
    CONTROL_ROLES.has(element?.getAttribute?.("role") ?? "")
  );
}

/** Whether a key press goes to editable text, or there is selected text in `target`. */
function isForText(target: Window, event: KeyboardEvent): boolean {
  const element = event.target as {
    isContentEditable?: boolean;
    tagName?: string;
    selectionStart?: number | null;
  } | null;
  // A text field has a caret (`selectionStart`); a checkbox, switch or button input has none.
  const textField =
    (element?.tagName === "INPUT" || element?.tagName === "TEXTAREA") &&
    typeof element.selectionStart === "number";
  if (element?.isContentEditable === true || textField) {
    return true;
  }
  const selection = target.getSelection();
  return selection !== null && !selection.isCollapsed && selection.toString() !== "";
}

/** The symbol keys whose own character a shortcut names: the interface zoom's `=` and `-`. */
const SYMBOL_KEYS: Readonly<Record<string, string>> = { Equal: "=", Minus: "-" };

/**
 * The character a key types without modifiers on a US layout: `KeyS` is "s", `Digit2` is "2",
 * `Equal` is "="; else undefined.
 */
function ownCharacter(code: string): string | undefined {
  const match = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code);
  return (match?.[1] ?? match?.[2])?.toLowerCase() ?? SYMBOL_KEYS[code];
}

/**
 * Whether a key press typed a character with AltGr. On Windows, Chromium sets AltGraph for any
 * Ctrl+Alt press when the layout has AltGr (German, French, Polish…), not only for the right Alt
 * key, so AltGraph alone can't tell typing from a shortcut: a German Ctrl+Alt+S has key "s", code
 * `KeyS`, and is Save version. It's typing when the key gives one character that isn't the key's
 * own letter or digit (Hungarian AltGr+V: key "@", code `KeyV`).
 */
function typedWithAltGr(
  event: Pick<KeyboardEvent, "key" | "code"> & {
    readonly getModifierState?: KeyboardEvent["getModifierState"];
  },
): boolean {
  if (event.getModifierState?.("AltGraph") !== true || [...event.key].length !== 1) {
    return false;
  }
  return event.key.toLowerCase() !== ownCharacter(event.code);
}

/**
 * Runs registered commands from their shortcuts on `target` (the editor window, or the canvas
 * iframe's). Listens in the bubble phase, so keys that something else already handled (text fields,
 * the history keys) never run a command twice. Shortcuts without `Mod` (arrows, Delete, `?`) don't
 * run while a control that uses those keys has focus: a text field, editable text, a list or a
 * menu. Text's own keys (Copy, Cut, Paste, Mod+K) don't run a command while text would take them.
 * A command that works `everywhere` (F6, F1) listens in the capture phase instead, so no control
 * keeps its key from it: the page's text stops the keys it gets from going further (5.5).
 */
export function installCommandShortcuts(target: Window, registry: CommandRegistry): () => void {
  const onKeyDown = (event: KeyboardEvent, everywhere: boolean) => {
    // While a dialog (the sheet, Link, Rename) or a menu is open, no command runs: the page behind
    // it must not change, and Mod keys such as Mod+D would change it.
    if (event.defaultPrevented || event.repeat || isInDialog(event.target, document)) {
      return;
    }
    // A character typed with AltGr (Hungarian AltGr+V is @, Polish AltGr+S is ś) is the text's,
    // never a command's (#290).
    if (typedWithAltGr(event)) {
      return;
    }
    const inControl = isFocusedControl(event.target);
    const command = registry
      .list()
      .find(
        (entry) =>
          (entry.everywhere === true) === everywhere &&
          keysOf(entry).some(
            (shortcut) =>
              (everywhere || !inControl || parseShortcut(shortcut).mod) &&
              matchesShortcut(event, shortcut) &&
              !(entry.textKeys?.includes(shortcut) === true && isForText(target, event)),
          ),
      );
    if (command !== undefined && registry.run(command.id)) {
      event.preventDefault();
    }
  };
  const early = (event: KeyboardEvent) => onKeyDown(event, true);
  const late = (event: KeyboardEvent) => onKeyDown(event, false);
  target.addEventListener("keydown", early, { capture: true });
  target.addEventListener("keydown", late);
  return () => {
    target.removeEventListener("keydown", early, { capture: true });
    target.removeEventListener("keydown", late);
  };
}
