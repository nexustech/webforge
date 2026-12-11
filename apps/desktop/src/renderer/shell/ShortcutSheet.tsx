import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { SearchIcon } from "lucide-react";
import { createElement, useEffect, useId, useRef, useState } from "react";
import { useCommandRegistry, useCommands } from "./command-context.js";
import { registerCommandDialog } from "./command-dialog.js";
import { COMMAND_IDS } from "./command-ids.js";
import { SheetGroups } from "./SheetGroups.js";
import { OTHER_SHORTCUTS } from "./shortcut-standard.js";

/** Help › Keyboard Shortcuts' command, without what it runs. */
const shortcutsCommand = () => ({
  id: COMMAND_IDS.shortcuts,
  label: t("command.shortcuts"),
  menu: "help" as const,
});

/**
 * Help › Keyboard Shortcuts, and `?` (F-ED-27), as the editor's window registers it (#2007): its
 * shortcuts and the editor's own keys, saving, text and Layers.
 */
export function registerShortcutSheet(ctx: Parameters<typeof registerCommandDialog>[0]) {
  return registerCommandDialog(ctx, {
    id: "shortcuts",
    command: shortcutsCommand(),
    render: ({ open, close }) =>
      createElement(ShortcutSheetDialog, {
        open,
        onOpenChange: (next) => {
          if (!next) close();
        },
        others: OTHER_SHORTCUTS,
      }),
  });
}

/**
 * The shortcut sheet as the start screen draws it, registering its own command until the start
 * screen takes the shell's (#2008): only the commands' keys, as saving, text and Layers aren't there.
 */
export function ShortcutSheet() {
  const registry = useCommandRegistry();
  const [open, setOpen] = useState(false);
  useEffect(
    () => registry.register({ ...shortcutsCommand(), run: () => setOpen(true) }),
    [registry],
  );
  return <ShortcutSheetDialog open={open} onOpenChange={setOpen} others={[]} />;
}

/**
 * Every shortcut, by what it is for, generated from the command registry and the shortcut standard
 * so it can't disagree with the menus, and `others`, the keys that aren't commands. A search box at
 * the top filters it by a shortcut's name or keys (#1410).
 */
export function ShortcutSheetDialog({
  open,
  onOpenChange,
  others,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly others: typeof OTHER_SHORTCUTS;
}) {
  const commands = useCommands();
  const [search, setSearch] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const id = useId();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        // Opened again, it lists every shortcut.
        if (!next) setSearch("");
      }}
    >
      {/* As high whatever the search leaves, so the box doesn't move while people type; wider on a
          wide window, for three columns, and never wider than the window. */}
      <DialogContent
        className="[--dialog-height:min(40rem,var(--dialog-max-height))] h-(--dialog-height) content-start sm:max-w-[min(48rem,calc(100%-2rem))] lg:max-w-[min(64rem,calc(100%-2rem))]"
        onEscapeKeyDown={(event) => {
          // Esc clears the search first, then closes.
          if (search !== "") {
            event.preventDefault();
            setSearch("");
            field.current?.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("shortcuts.title")}</DialogTitle>
          <DialogDescription>{t("shortcuts.description")}</DialogDescription>
        </DialogHeader>
        {/* Stays at the top while the shortcuts scroll under it. */}
        <div className="sticky top-0 z-10 -mx-4 -my-1 bg-card px-4 py-1">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-6 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={field}
            type="search"
            aria-label={t("shortcuts.search")}
            aria-controls={`${id}-groups`}
            placeholder={t("shortcuts.search")}
            className="pl-7"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </div>
        {open && (
          <div id={`${id}-groups`}>
            <SheetGroups commands={commands} idPrefix={id} others={others} search={search} />
          </div>
        )}
        {/* Nothing to save: one Close (#1444). */}
        <DialogFooter>
          <DialogCloseButton />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
