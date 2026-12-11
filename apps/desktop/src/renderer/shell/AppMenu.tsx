import {
  formatShortcut,
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
  reasonsShown,
  WithTooltip,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { MenuIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { CommandLabel, commandItemProps, reasonOf } from "./CommandLabel.js";
import { useCommandRegistry, useCommands } from "./command-context.js";
import { type Command, type MenuId, menuEntries } from "./commands.js";
import { entryId, inGroups, isOwnSubmenu } from "./menu-groups.js";

const MENUS: readonly MenuId[] = ["file", "edit", "view", "site", "help"];

const MENU_LABELS = {
  file: "shell.menu.file",
  edit: "shell.menu.edit",
  view: "shell.menu.view",
  site: "shell.menu.site",
  help: "shell.menu.help",
} as const;

/**
 * The title bar's app menu (File, Edit, View, Site, Help), listing the registered commands in
 * their groups, a separator between (#1016); an item can open a submenu (File › Open Recent,
 * 3.18), which the arrow keys open and leave. A disabled item says why under its name, when its
 * command does (#1010). While the title bar is narrower than 1280 px the menus' titles fold into
 * one Menu button, whose menu has them as submenus, in the same order and groups (#1166): there,
 * the words would leave no room for the search box, Site Check's count and Publish.
 */
export function AppMenu() {
  const registry = useCommandRegistry();
  const commands = useCommands();

  // `shown`: whether it shows its reason, or the last of its run does (#2187).
  const item = (command: Command, shown: boolean) => (
    <MenubarItem
      key={command.id}
      {...commandItemProps(command, shown)}
      onSelect={() => registry.run(command.id)}
    >
      <CommandLabel command={command} reasonShown={shown} />
      {command.shortcut !== undefined && (
        <MenubarShortcut>{formatShortcut(command.shortcut)}</MenubarShortcut>
      )}
    </MenubarItem>
  );

  /** A submenu's items, a run sharing one reason showing it once as the menu's do. */
  const submenuItems = (submenu: readonly Command[]) => {
    const shown = reasonsShown(submenu, reasonOf, (each) => each.separated === true);
    return submenu.map((each, index) => (
      <Fragment key={each.id}>
        {each.separated === true && <MenubarSeparator />}
        {item(each, shown[index] === true)}
      </Fragment>
    ));
  };

  // Each menu's title and what it lists, the empty ones left out.
  const menus = MENUS.flatMap((menu) => {
    const entries = inGroups(
      menu,
      menuEntries(commands, (command) => command.menu === menu),
    );
    if (entries.length === 0) return [];
    // A run of items sharing one reason shows it once, under the last (#2187; product owner).
    const shown = reasonsShown(
      entries,
      (entry) => (isOwnSubmenu(entry) ? undefined : reasonOf(entry.command)),
      (entry) => entry.separated === true,
    );
    const content: ReactNode = entries.map((entry, index) => (
      <Fragment key={entryId(entry)}>
        {entry.separated && <MenubarSeparator />}
        {isOwnSubmenu(entry) ? (
          // One of the menu's own (Edit › Style): never off, so its commands' reasons can be read.
          <MenubarSub>
            <MenubarSubTrigger>{entry.label}</MenubarSubTrigger>
            <MenubarSubContent>{submenuItems(entry.submenu)}</MenubarSubContent>
          </MenubarSub>
        ) : entry.submenu.length === 0 ? (
          item(entry.command, shown[index] === true)
        ) : (
          <MenubarSub>
            <MenubarSubTrigger {...commandItemProps(entry.command, shown[index] === true)}>
              <CommandLabel command={entry.command} reasonShown={shown[index] === true} />
            </MenubarSubTrigger>
            <MenubarSubContent>{submenuItems(entry.submenu)}</MenubarSubContent>
          </MenubarSub>
        )}
      </Fragment>
    ));
    return [{ menu, title: t(MENU_LABELS[menu]), content }];
  });

  return (
    <>
      {/* Written out in full: Tailwind finds its classes in the source as they are. */}
      <Menubar aria-label={t("shell.menu")} className="hidden @min-[1280px]/title-bar:flex">
        {menus.map(({ menu, title, content }) => (
          <MenubarMenu key={menu} value={menu}>
            <MenubarTrigger>{title}</MenubarTrigger>
            <MenubarContent>{content}</MenubarContent>
          </MenubarMenu>
        ))}
      </Menubar>
      <Menubar aria-label={t("shell.menu")} className="@min-[1280px]/title-bar:hidden">
        <MenubarMenu value="menu">
          <WithTooltip tooltip={t("shell.menu.folded.tooltip")}>
            <MenubarTrigger
              aria-label={t("shell.menu.folded")}
              className="size-7 justify-center px-0"
            >
              <MenuIcon aria-hidden className="size-4" />
            </MenubarTrigger>
          </WithTooltip>
          <MenubarContent>
            {menus.map(({ menu, title, content }) => (
              <MenubarSub key={menu}>
                <MenubarSubTrigger>{title}</MenubarSubTrigger>
                <MenubarSubContent>{content}</MenubarSubContent>
              </MenubarSub>
            ))}
          </MenubarContent>
        </MenubarMenu>
      </Menubar>
    </>
  );
}
