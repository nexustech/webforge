import { reasonsShown } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { shortened } from "@webforge/model";
import type { AppApi, NativeMenus } from "../../shared/ipc/app.js";
import { reportFailure } from "../log.js";
import { reasonOf } from "./CommandLabel.js";
import { COMMAND_IDS, isCommandId } from "./command-ids.js";
import {
  type Command,
  type CommandRegistry,
  electronAccelerator,
  hasModalOpen,
  type MenuId,
  menuEntries,
} from "./commands.js";
import { inGroups, isOwnSubmenu } from "./menu-groups.js";

/**
 * Commands a Mac lists in its application menu (Webforge › Settings…, LF-12), whatever their
 * menu in the window's own menus elsewhere.
 */
const APP_MENU: ReadonlySet<string> = new Set([COMMAND_IDS.settings]);

/**
 * The most characters of an item's label in macOS's menu bar: more than any step the editor names
 * ("Undo Renamed “…” to “…”" with two 100-character names is about 225, #1739), so only an AI
 * app's own words could be cut.
 */
const NATIVE_LABEL_SHOWN = 240;

/** The menus, in the menu bar's order, and their names. */
const MENUS: readonly {
  readonly id: MenuId | "app";
  readonly label: () => string;
}[] = [
  { id: "app", label: () => t("app.name") },
  { id: "file", label: () => t("shell.menu.file") },
  { id: "edit", label: () => t("shell.menu.edit") },
  { id: "view", label: () => t("shell.menu.view") },
  { id: "site", label: () => t("shell.menu.site") },
  { id: "help", label: () => t("shell.menu.help") },
];

/**
 * A command as an item of macOS's menu bar: its full label or label, whether it can run and why
 * not (#1010), and its keys.
 */
const nativeItem = (command: Command, reasonShown: boolean) => ({
  id: command.id,
  // The step Undo and Redo will take back or make again (#1739): macOS shows it whole, up to a
  // length no step of the editor's reaches, which keeps it inside what main takes.
  label: shortened(command.fullLabel ?? command.label, NATIVE_LABEL_SHOWN),
  enabled: command.enabled !== false,
  // Under the last of a run sharing it only (#2187; product owner), as the title bar's menus do.
  ...(reasonShown && reasonOf(command) !== undefined ? { reason: reasonOf(command) } : {}),
  ...(command.shortcut === undefined ? {} : { accelerator: electronAccelerator(command.shortcut) }),
});

/**
 * The registry's menus as macOS's menu bar shows them: each menu's commands in their groups
 * (#1016), with their keys, and the submenus they open (File › Open Recent, 3.18).
 */
export function nativeMenusOf(registry: Pick<CommandRegistry, "list">): NativeMenus {
  const commands = registry.list();
  return MENUS.map(({ id, label }) => {
    const entries = inGroups(
      id,
      menuEntries(commands, (command) =>
        id === "app" ? APP_MENU.has(command.id) : command.menu === id && !APP_MENU.has(command.id),
      ),
    );
    const shown = reasonsShown(
      entries,
      (entry) => (isOwnSubmenu(entry) ? undefined : reasonOf(entry.command)),
      (entry) => entry.separated,
    );
    return {
      id,
      label: label(),
      items: entries.map((entry, index) => ({
        // One of the menu's own submenus (Edit › Style) is never off and has no keys.
        ...(isOwnSubmenu(entry)
          ? { id: entry.id, label: entry.label, enabled: true }
          : nativeItem(entry.command, shown[index] === true)),
        // A group's first item (#1016).
        ...(entry.separated ? { separated: true as const } : {}),
        ...(entry.submenu.length === 0 ? {} : { submenu: nativeSubmenu(entry.submenu) }),
      })),
    };
  }).filter((menu) => menu.items.length > 0);
}

/** A submenu's items, a run sharing one reason showing it once as the menus' do (#2187). */
function nativeSubmenu(submenu: readonly Command[]) {
  const shown = reasonsShown(submenu, reasonOf, (each) => each.separated === true);
  return submenu.map((each, index) => ({
    ...nativeItem(each, shown[index] === true),
    ...(each.separated === true ? { separated: true as const } : {}),
  }));
}

/** The editor's Undo and Redo, which are the text's own in a dialog. */
const TEXT_EDITS: Readonly<Record<string, "undo" | "redo">> = {
  [COMMAND_IDS.undo]: "undo",
  [COMMAND_IDS.redo]: "redo",
};

/** The editor window's document, as a command chosen in the menu bar needs it. */
type MenuDocument = Pick<Document, "querySelector" | "execCommand">;

/**
 * Runs command `id`, chosen in the menu bar or by its keys there. Not while a dialog or a menu has
 * the keys, as the window's own menus can't be reached then; Undo and Redo are the dialog's text's
 * there (a Cmd+Z the editor leaves to a dialog reaches the menu bar, which has no Undo role).
 */
function runFromMenuBar(registry: Pick<CommandRegistry, "run">, id: string, doc: MenuDocument) {
  if (!hasModalOpen(doc)) {
    // From main, so text: an id that names no command runs nothing (#2002).
    if (isCommandId(id)) registry.run(id);
    return;
  }
  const edit = TEXT_EDITS[id];
  if (edit !== undefined) doc.execCommand(edit);
}

/**
 * Shows the registry's menus in macOS's menu bar (LF-13), again whenever its commands change, and
 * runs a command chosen there. Changes in a burst (a selection changing what's enabled) are sent
 * once, and the same menus aren't sent twice. Returns a function that stops.
 */
export function syncNativeMenus(
  registry: Pick<CommandRegistry, "list" | "run" | "subscribe">,
  app: Pick<AppApi, "setNativeMenus" | "onRunCommand">,
  doc: MenuDocument = globalThis.document,
): () => void {
  let sent = "";
  let pending: ReturnType<typeof setTimeout> | undefined;
  const send = () => {
    pending = undefined;
    const menus = nativeMenusOf(registry);
    const key = JSON.stringify(menus);
    if (key === sent) return;
    sent = key;
    // silent: refused by main's check, the menu bar stays as it was, and the command box has every
    // command. Always logged (#432).
    void app.setNativeMenus(menus).catch((error: unknown) => reportFailure("menus.native", error));
  };
  const schedule = () => {
    if (pending === undefined) pending = setTimeout(send, 50);
  };
  send();
  const stopListening = registry.subscribe(schedule);
  const stopRunning = app.onRunCommand((id) => runFromMenuBar(registry, id, doc));
  return () => {
    stopListening();
    stopRunning();
    if (pending !== undefined) clearTimeout(pending);
  };
}
