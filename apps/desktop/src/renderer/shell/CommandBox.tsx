import {
  Command,
  CommandEmpty,
  CommandFallback,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  filterForgiving,
  formatShortcut,
  WithTooltip,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { shortened } from "@webforge/model";
import { BookOpenIcon, SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { CommandLabel, commandRowProps, reasonOf } from "./CommandLabel.js";
import { useCommandRegistry, useCommands } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { type Command as AppCommand, type PaletteGroup, submenuOpeners } from "./commands.js";

/** The palette's groups, in order: the app's commands, pages to go to, things to add, help. */
const GROUPS = [
  { id: "commands", heading: "shell.commandBox.commands" },
  { id: "pages", heading: "shell.commandBox.pages" },
  { id: "add", heading: "shell.commandBox.add" },
  { id: "help", heading: "shell.commandBox.help" },
] as const satisfies readonly { id: PaletteGroup | "commands"; heading: string }[];

/** Props of {@link CommandBox}. */
export type CommandBoxProps = {
  /** Shown in the box while closed, like a document title (UI1). */
  readonly siteName: string;
  /**
   * Opens Help searching what was typed: offered as *Search Help for “…”* when no command matches
   * (UI rules §9.5, #1938). Not offered without it.
   */
  readonly searchHelp?: ((query: string) => void) | undefined;
  /** Leaves its shortcut out, for want of room (#3080): View's Search Commands still shows it. */
  readonly compact?: boolean;
};

/** The most characters of what was typed that *Search Help for “…”* shows, before "…". */
const SHOWN_QUERY_MOST = 40;

/**
 * The title bar's central box: shows the site's name and opens the command palette (Ctrl/Cmd+P,
 * F-ED-26, UX-11): every enabled command with its shortcut, the pages to go to, and the sections
 * and elements to add (those with nowhere to go shown off), found by fuzzy search. Choosing one
 * closes the palette and runs it. A disabled command that says why is shown off, with why (#1010).
 */
export function CommandBox({ siteName, searchHelp, compact = false }: CommandBoxProps) {
  const registry = useCommandRegistry();
  const commands = useCommands();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const openBox = (next: boolean) => {
    setOpen(next);
    if (next) setSearch("");
  };
  // Its key (Mod+P, UX-11) comes from the shortcut standard, like every command's.
  const ownKey = commands.find((command) => command.id === COMMAND_IDS.commandBox)?.shortcut;

  useEffect(
    () =>
      registry.register({
        id: COMMAND_IDS.commandBox,
        label: t("command.commandBox"),
        menu: "view",
        run: () => {
          setSearch("");
          setOpen(true);
        },
      }),
    [registry],
  );

  // Every command, those that can't run saying why (#1010, #2187). An item that opens a submenu
  // runs nothing: its submenu's commands are listed instead (3.18).
  const openers = submenuOpeners(commands);
  const shown = commands.filter(
    (command) =>
      command.id !== COMMAND_IDS.commandBox &&
      // Open Recent's placeholder with no sites: it says so in the menu, and runs nothing.
      command.id !== COMMAND_IDS.noRecent &&
      !openers.has(command.id) &&
      // Nor one hidden while it has nothing to do (#2187).
      command.hidden !== true,
  );
  // Each group's commands that can run first, then those that say why not (#1010).
  const inGroup = (group: PaletteGroup | "commands") =>
    shown
      .filter((command) => (command.palette ?? "commands") === group)
      .toSorted((a, b) => Number(reasonOf(a) !== undefined) - Number(reasonOf(b) !== undefined));
  const item = (command: AppCommand) => (
    <CommandItem
      key={command.id}
      value={command.id}
      keywords={[
        command.paletteLabel ?? command.fullLabel ?? command.label,
        ...(command.keywords ?? []),
      ]}
      // biome-ignore lint/plugin/no-bare-disabled: its row shows the command's reason (`commandRowProps`); #2304 replaces it.
      disabled={command.enabled === false}
      {...commandRowProps(command)}
      onSelect={() => {
        setOpen(false);
        registry.run(command.id);
      }}
    >
      <CommandLabel command={command} label={command.paletteLabel} />
      {command.shortcut !== undefined && (
        <CommandShortcut>{formatShortcut(command.shortcut)}</CommandShortcut>
      )}
    </CommandItem>
  );

  return (
    <>
      {/* As wide as its place, whose least width the title bar sets (#1166). A name cut short shows
          whole in a tooltip, on pointing and on the keyboard's focus (#1731). */}
      <WithTooltip tooltip={siteName} whenCut>
        <button
          type="button"
          className="flex h-7 w-full max-w-md min-w-0 items-center gap-2 rounded-md bg-input px-2 text-sm outline-none hover:bg-input/80 focus-visible:focus-ring"
          aria-haspopup="dialog"
          onClick={() => openBox(true)}
        >
          {/* Named by its content, so the name includes the visible site name (WCAG 2.5.3). */}
          <span className="sr-only">{t("shell.commandBox.open")}</span>
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-left">{siteName}</span>
          {ownKey !== undefined && !compact && (
            <kbd className="font-sans text-xs text-muted-foreground">{formatShortcut(ownKey)}</kbd>
          )}
        </button>
      </WithTooltip>
      <Dialog open={open} onOpenChange={openBox}>
        {/* Near the top, not centred: no taller than the window below it, less a margin. */}
        <DialogContent
          showClose={false}
          className="top-24 max-h-[calc(100dvh-7rem)] translate-y-0 gap-0 p-0 sm:max-w-lg"
        >
          <DialogTitle className="sr-only">{t("shell.commandBox.title")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("shell.commandBox.description")}
          </DialogDescription>
          <Command label={t("shell.commandBox.title")} filter={filterForgiving}>
            <CommandInput
              placeholder={t("shell.commandBox.placeholder")}
              value={search}
              onValueChange={setSearch}
            />
            <CommandList>
              <CommandEmpty>{t("shell.commandBox.empty")}</CommandEmpty>
              {GROUPS.map(({ id, heading }) => {
                const items = inGroup(id);
                return items.length === 0 ? null : (
                  <CommandGroup key={id} heading={t(heading)}>
                    {items.map(item)}
                  </CommandGroup>
                );
              })}
              {searchHelp === undefined ? null : (
                <CommandFallback
                  value="shell.commandBox.searchHelp"
                  onSelect={() => {
                    setOpen(false);
                    searchHelp(search.trim());
                  }}
                >
                  <BookOpenIcon aria-hidden />
                  {t("shell.commandBox.searchHelp", {
                    query: shortened(search.trim(), SHOWN_QUERY_MOST + 1),
                  })}
                </CommandFallback>
              )}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
