import { type MessageKey, t } from "@webforge/i18n";
import { COMMAND_IDS, type CommandId } from "./command-ids.js";
import type { Command, MenuEntry, MenuId } from "./commands.js";

/** The names of Edit's submenus and their items (#1016). */
type MenuKey = Extract<MessageKey, `shell.menu.edit.${string}`>;

/** An item of a submenu: its command's id, and a shorter name there when its own repeats it. */
type SubmenuItem = CommandId | { readonly id: CommandId; readonly label: MenuKey };

/** A submenu of a menu's own (Edit › Style, #1016): its item's id, name and commands. */
type Submenu = {
  readonly submenu: `menu.${string}`;
  readonly label: MenuKey;
  readonly items: readonly SubmenuItem[];
};

/** An item of a group: a command's id, or a submenu of commands. */
type GroupItem = CommandId | Submenu;

/**
 * The groups of the menus that have them, in order (#1016, #1165), none longer than seven, so a
 * menu reads in parts and fits a 640 px window with 24 px rows (#1181), scrolling a row or two in
 * the smallest, 600 px. A command a menu's groups leave out comes after them, in a group of its
 * own.
 * - File: opening a site; saving it and its versions; previewing, exporting and publishing;
 *   settings; closing.
 * - Edit: undo; the clipboard; arranging; the Style, Select and Shared Section submenus; notes;
 *   find.
 * - View: searching and moving about the window; the panels; the canvas's device and outlines; its
 *   zoom; the interface's zoom; appearance and modes.
 * - Site: its settings and its look; what it's checked for and its versions.
 * - Help: learning the app; when something's wrong; about the app (#1744).
 */
export const MENU_GROUPS: Record<MenuId, readonly (readonly GroupItem[])[]> = {
  file: [
    [
      COMMAND_IDS.newSite,
      COMMAND_IDS.quickStart,
      COMMAND_IDS.openSite,
      COMMAND_IDS.openRecent,
      COMMAND_IDS.openSiteZip,
    ],
    [COMMAND_IDS.saveVersion, COMMAND_IDS.saveKeptCopy, COMMAND_IDS.saveSiteZip],
    [
      COMMAND_IDS.preview,
      COMMAND_IDS.previewOnPhone,
      COMMAND_IDS.stopPhonePreview,
      COMMAND_IDS.savePageImage,
      COMMAND_IDS.savePagePdf,
      COMMAND_IDS.exportSite,
      COMMAND_IDS.publish,
    ],
    [COMMAND_IDS.settings, COMMAND_IDS.aiApps],
    [COMMAND_IDS.closeSite],
  ],
  view: [
    [COMMAND_IDS.commandBox, COMMAND_IDS.nextRegion, COMMAND_IDS.previousRegion],
    [
      COMMAND_IDS.toggleLeftPanels,
      COMMAND_IDS.toggleRightPanels,
      COMMAND_IDS.toggleDrawer,
      COMMAND_IDS.undoHistory,
      COMMAND_IDS.resetPanels,
    ],
    [
      COMMAND_IDS.desktopView,
      COMMAND_IDS.tabletView,
      COMMAND_IDS.mobileView,
      COMMAND_IDS.showOutlines,
      COMMAND_IDS.elementNames,
    ],
    [COMMAND_IDS.zoomIn, COMMAND_IDS.zoomOut, COMMAND_IDS.zoomActual, COMMAND_IDS.zoomFit],
    [COMMAND_IDS.interfaceZoomIn, COMMAND_IDS.interfaceZoomOut, COMMAND_IDS.interfaceZoomReset],
    [COMMAND_IDS.theme, COMMAND_IDS.editorMode, COMMAND_IDS.editorLevel],
  ],
  site: [
    [
      COMMAND_IDS.siteSettings,
      COMMAND_IDS.showTheme,
      COMMAND_IDS.themeStudio,
      COMMAND_IDS.stylesheet,
    ],
    [COMMAND_IDS.siteCheck, COMMAND_IDS.versionHistory],
  ],
  edit: [
    [COMMAND_IDS.undo, COMMAND_IDS.redo],
    [
      COMMAND_IDS.cut,
      COMMAND_IDS.copy,
      COMMAND_IDS.paste,
      COMMAND_IDS.duplicate,
      COMMAND_IDS.delete,
    ],
    [
      COMMAND_IDS.moveUp,
      COMMAND_IDS.moveDown,
      COMMAND_IDS.editText,
      COMMAND_IDS.rename,
      COMMAND_IDS.toggleHidden,
    ],
    [
      {
        submenu: "menu.edit.style",
        label: "shell.menu.edit.style",
        items: [
          COMMAND_IDS.styleThis,
          COMMAND_IDS.copyStyle,
          COMMAND_IDS.pasteStyle,
          COMMAND_IDS.applyLookOnPage,
          COMMAND_IDS.applyLookOnSite,
        ],
      },
      {
        submenu: "menu.edit.select",
        label: "shell.menu.edit.select",
        items: [COMMAND_IDS.selectParent, COMMAND_IDS.selectChild, COMMAND_IDS.selectSimilar],
      },
      {
        submenu: "menu.edit.sharedSection",
        label: "shell.menu.edit.sharedSection",
        // Its own word left out of its items' names: "Rename…", not "Rename Shared Section…".
        items: [
          COMMAND_IDS.saveSharedSection,
          { id: COMMAND_IDS.renameSharedSection, label: "shell.menu.edit.sharedSection.rename" },
          { id: COMMAND_IDS.deleteSharedSection, label: "shell.menu.edit.sharedSection.delete" },
          { id: COMMAND_IDS.detachSharedSection, label: "shell.menu.edit.sharedSection.detach" },
          COMMAND_IDS.pasteLinked,
        ],
      },
    ],
    [COMMAND_IDS.note, COMMAND_IDS.resolveNote],
    [COMMAND_IDS.findReplace],
  ],
  help: [
    [
      COMMAND_IDS.help,
      COMMAND_IDS.shortcuts,
      COMMAND_IDS.tour,
      COMMAND_IDS.tryExample,
      COMMAND_IDS.assistantExamples,
    ],
    // Open Crash Reports Folder (#2060): the usage summary doesn't count it (UNCOUNTED, BD-1).
    [COMMAND_IDS.reportProblem, COMMAND_IDS.diagnostics, COMMAND_IDS.openCrashReports],
    [COMMAND_IDS.licences, COMMAND_IDS.about],
  ],
};

/** An item of a menu, and whether a separator comes before it: it starts a group. */
export type GroupedEntry = DrawnEntry & { readonly separated: boolean };

/** The id of a submenu's item, and its shorter name there, if it has one. */
const itemOf = (item: SubmenuItem) =>
  typeof item === "string" ? { id: item, label: undefined } : item;

/**
 * One of a menu's own submenus (Edit › Style, #1016), as drawn: its name and the commands it lists.
 * Its item runs nothing and is never off, so its commands' reasons can still be read. It is no
 * command: its id names the submenu (#2002).
 */
export type OwnSubmenu = {
  readonly id: Submenu["submenu"];
  readonly label: string;
  readonly submenu: readonly Command[];
};

/** An item of a menu as drawn: a command (with the submenu it opens, if any), or an own submenu. */
export type DrawnEntry = MenuEntry | OwnSubmenu;

/** Whether `entry` is one of a menu's own submenus, not a command. */
export const isOwnSubmenu = (entry: DrawnEntry): entry is OwnSubmenu => !("command" in entry);

/** The id `entry` is drawn by: its command's, or its own submenu's. */
export const entryId = (entry: DrawnEntry): string =>
  isOwnSubmenu(entry) ? entry.id : entry.command.id;

/** A menu's own submenu, opening its `commands` (#1016). */
function submenuEntry(submenu: Submenu, commands: ReadonlyMap<string, Command>): OwnSubmenu {
  return {
    id: submenu.submenu,
    label: t(submenu.label),
    submenu: submenu.items.flatMap((each) => {
      const { id, label } = itemOf(each);
      const command = commands.get(id);
      if (command === undefined) return [];
      return [label === undefined ? command : { ...command, label: t(label) }];
    }),
  };
}

/**
 * `entries` of `menu` in its groups' order, a separator before each group but the first, and its
 * own submenus gathering their commands (#1016). The macOS app menu, which has no groups of its
 * own, keeps the registration order, with no separators. A submenu none of whose commands are
 * registered is left out.
 */
export function inGroups(menu: MenuId | "app", entries: readonly MenuEntry[]): GroupedEntry[] {
  if (menu === "app") return entries.map((entry) => ({ ...entry, separated: false }));
  const groups = MENU_GROUPS[menu];
  const place = new Map<string, readonly [number, number]>();
  const inSubmenu = new Map<string, Command>();
  const submenuIds = new Set<string>();
  groups.forEach((items, group) => {
    items.forEach((item, index) => {
      if (typeof item === "string") {
        place.set(item, [group, index]);
        return;
      }
      place.set(item.submenu, [group, index]);
      for (const each of item.items) submenuIds.add(itemOf(each).id);
    });
  });
  for (const { command } of entries) {
    if (submenuIds.has(command.id)) inSubmenu.set(command.id, command);
  }
  const own = groups.flatMap((items) =>
    items.flatMap((item) => (typeof item === "string" ? [] : [submenuEntry(item, inSubmenu)])),
  );
  const ranked = [
    ...entries.filter(({ command }) => !submenuIds.has(command.id)),
    ...own.filter((entry) => entry.submenu.length > 0),
  ].map((entry: DrawnEntry, order) => {
    const [group, index] = place.get(entryId(entry)) ?? [groups.length, order];
    return { entry, group, index };
  });
  ranked.sort((a, b) => a.group - b.group || a.index - b.index);
  return ranked.map(({ entry, group }, at) => ({
    ...entry,
    separated: at > 0 && group !== ranked[at - 1]?.group,
  }));
}
