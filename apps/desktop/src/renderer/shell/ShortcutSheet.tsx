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
import { createElement, useId, useRef, useState } from "react";
import { useCommands } from "./command-context.js";
import { type CommandDialogContext, registerCommandDialog } from "./command-dialog.js";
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
 * Help › Keyboard Shortcuts, and `?` (F-ED-27): its commands' shortcuts, and with a site open the
 * editor's own keys too, saving, text and Layers (#2008), which the start screen hasn't.
 */
export function registerShortcutSheet(ctx: CommandDialogContext, siteOpen: boolean) {
  return registerCommandDialog(ctx, {
    id: "shortcuts",
    command: shortcutsCommand(),
    render: ({ open, onOpenChange }) =>
      createElement(ShortcutSheetDialog, {
        open,
        onOpenChange,
        others: siteOpen ? OTHER_SHORTCUTS : [],
      }),
  });
}

/**
 * Every shortcut, by what it is for, generated from the command registry and the shortcut standard
 * so it can't disagree with the menus, and `others`, the keys that aren't commands. A search box at
 * the top filters it by a shortcut's name or keys (#1410).
 */
function ShortcutSheetDialog({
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
