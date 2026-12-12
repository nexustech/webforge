import {
  focusMovedAway,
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
  useMenuDialog,
  WithTooltip,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { MenuIcon } from "lucide-react";
import { Fragment, type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from "react";
import { CommandLabel, commandItemProps, reasonOf } from "./CommandLabel.js";
import { useCommandRegistry, useCommands } from "./command-context.js";
import { type Command, type MenuId, menuEntries } from "./commands.js";
import { entryId, inGroups, isOwnSubmenu } from "./menu-groups.js";

const MENUS: readonly MenuId[] = ["file", "edit", "view", "site", "help"];

/** A menu's title, and a menu's content or submenu. */
const TITLE = '[data-slot="menubar-trigger"]';
const MENU = '[data-slot="menubar-content"], [data-slot="menubar-sub-content"]';

/** The keys that open a focused title's menu (Radix's Menubar). */
const OPENING_KEYS: ReadonlySet<string> = new Set(["Enter", " ", "ArrowDown"]);

/**
 * Whether `event` is a press that opens a title's menu: a plain left press, or a key that opens
 * one, on the menu bar itself. Presses on a menu reach the bar through React's tree too.
 */
function opens(event: PointerEvent<HTMLElement> | KeyboardEvent<HTMLElement>): boolean {
  if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return false;
  return "key" in event
    ? OPENING_KEYS.has(event.key)
    : event.button === 0 && !event.ctrlKey && !event.metaKey;
}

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
 *
 * A chosen item's command runs once its menu has closed, with the focus given back to what had it
 * as the menu opened (#2385): a dialog it opens then gives the focus back there as it closes, as it
 * does when opened by its shortcut. Run as the item was chosen, the dialog took the item, gone by
 * then, for what opened it, and the focus went to the page.
 */
export function AppMenu() {
  const registry = useCommandRegistry();
  const commands = useCommands();

  // What had the focus as this opening of the menus began, and the title pressed to begin it
  // (#2385).
  const opening = useRef<{
    readonly before: HTMLElement | null;
    readonly title: HTMLElement | null;
  }>({
    before: null,
    title: null,
  });
  // Whether a menu is open: moving from one menu to the next is the same opening.
  const open = useRef(false);
  // Whether `remember` has seen the press that opens the next menu.
  const seen = useRef(false);
  const remember = (event: PointerEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    if (open.current || !opens(event)) return;
    seen.current = true;
    const document = event.currentTarget.ownerDocument;
    const active = document.activeElement;
    const title = event.target instanceof Element ? event.target.closest(TITLE) : null;
    opening.current = {
      // From the keyboard, on a title: the title, which is where the person was. Not an item of a
      // menu still fading out, which goes with it.
      before:
        active instanceof HTMLElement && active !== document.body && active.closest(MENU) === null
          ? active
          : null,
      title: title instanceof HTMLElement ? title : null,
    };
  };
  // Where the focus goes as a choice runs, when not where the choice keeps (`back`).
  const focusTo = useRef<HTMLElement | null | "stay">(null);
  // Where the focus goes back to is kept with the choice, as later presses change `opening`.
  const menuDialog = useMenuDialog<{
    readonly id: Command["id"];
    readonly back: HTMLElement | null;
  }>(({ id, back }) => {
    const to = focusTo.current ?? back;
    if (to !== "stay" && to?.isConnected === true) to.focus({ preventScroll: true });
    registry.run(id);
  });
  // A second press on an item of a menu already closing (a double-click) chooses nothing more:
  // `useMenuDialog` ignores a choice while one waits (#2397).
  const choose = (command: Command) => {
    // With nothing kept, the menu's title, as Radix gives it on a close without a choice.
    const title = document.querySelector<HTMLElement>(`${TITLE}[data-state="open"]`);
    menuDialog.choose({ id: command.id, back: opening.current.before ?? title });
  };
  const closed = (event: Event) => {
    // Put somewhere else while the menu faded out (a field clicked): it stays there.
    focusTo.current = focusMovedAway(event) ? "stay" : null;
    menuDialog.onCloseAutoFocus(event);
    focusTo.current = null;
    // An opening's element serves that opening only, until the menus close: a menu that closes as
    // the person moves on to the next is the same opening.
    if (!open.current) opening.current = { before: null, title: null };
  };
  const changed = (value: string) => {
    if (value !== "" && !open.current) {
      // An opening these handlers didn't see goes back to no element of an earlier one.
      if (!seen.current) opening.current = { before: null, title: null };
      seen.current = false;
      // A choice still waiting for its menu to fade out runs now: opened again, it won't (#689).
      // The focus goes to the title just pressed, where a dialog it opens gives it back: anywhere
      // else would close the menu just opened.
      focusTo.current = opening.current.title ?? "stay";
      menuDialog.onOpenChange(true);
      focusTo.current = null;
    }
    open.current = value !== "";
  };
  const menubarProps = {
    onPointerDownCapture: remember,
    onKeyDownCapture: remember,
    onValueChange: changed,
  };

  // `shown`: whether it shows its reason, or the last of its run does (#2187).
  const item = (command: Command, shown: boolean) => (
    <MenubarItem
      key={command.id}
      {...commandItemProps(command, shown)}
      onSelect={() => choose(command)}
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
      <Menubar
        {...menubarProps}
        aria-label={t("shell.menu")}
        className="hidden @min-[1280px]/title-bar:flex"
      >
        {menus.map(({ menu, title, content }) => (
          <MenubarMenu key={menu} value={menu}>
            <MenubarTrigger>{title}</MenubarTrigger>
            <MenubarContent onCloseAutoFocus={closed}>{content}</MenubarContent>
          </MenubarMenu>
        ))}
      </Menubar>
      <Menubar
        {...menubarProps}
        aria-label={t("shell.menu")}
        className="@min-[1280px]/title-bar:hidden"
      >
        <MenubarMenu value="menu">
          <WithTooltip tooltip={t("shell.menu.folded.tooltip")}>
            <MenubarTrigger
              aria-label={t("shell.menu.folded")}
              className="size-7 justify-center px-0"
            >
              <MenuIcon aria-hidden className="size-4" />
            </MenubarTrigger>
          </WithTooltip>
          <MenubarContent onCloseAutoFocus={closed}>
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
