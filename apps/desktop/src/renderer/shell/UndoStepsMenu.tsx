import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  WithTooltip,
} from "@webforge/editor-ui";
import type { HistoryState, ReadonlyStore } from "@webforge/history";
import { plural, reason, t } from "@webforge/i18n";
import { ChevronDownIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { reasonOf } from "./CommandLabel.js";
import { useCommand } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";

/** How many of the latest steps the menu lists; the Undo History panel lists them all. */
const UNDO_STEPS_SHOWN = 10;

/**
 * How far a step's tooltip opens from the step: past the menu's padding and border (`p-1` and 1 px,
 * editor-ui's `menuStyles.content`), then a tooltip's usual 4 px.
 */
const TOOLTIP_OFFSET = 9;

/** Props of {@link UndoStepsMenu}. */
export type UndoStepsMenuProps = {
  /** The site's history state: its steps and how many are applied. */
  readonly state: ReadonlyStore<HistoryState<unknown>>;
  /**
   * Undoes the step `entryId` and every later one, as one jump; the open site's, once its editor
   * is there (off until then).
   */
  readonly undoTo: ((entryId: string) => boolean) | undefined;
};

/**
 * The arrow beside the title bar's Undo (UX-16): the latest steps that can be undone, newest
 * first. Choosing one undoes it and every later one in one jump, as Undo History does, so nothing
 * is recorded and Redo brings them back. Off whenever Undo is.
 */
export function UndoStepsMenu({ state: store, undoTo }: UndoStepsMenuProps) {
  const undo = useCommand(COMMAND_IDS.undo);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  // The step the pointer or focus is on: it and every later one are undone together.
  const [focused, setFocused] = useState<number | null>(null);
  const steps = state.entries.slice(0, state.cursor).toReversed().slice(0, UNDO_STEPS_SHOWN);
  // Off with nothing to undo, saying so as Undo does (#2187).
  const off =
    (undo === undefined ? undefined : reasonOf(undo)) ??
    (undoTo === undefined || undo === undefined || steps.length === 0
      ? reason("editor.undo.none")
      : undefined);

  return (
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => {
        if (!open) setFocused(null);
      }}
    >
      {/* Its own tooltip, what it does, then why it's off while it is (#2187): one tooltip, not
          one round another, which Radix would close as the inner one opened. */}
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="-ml-0.5 w-7 [&_svg]:size-3"
          tooltip={t("shell.undoSteps")}
          unavailable={off ?? false}
          aria-label={t("shell.undoSteps")}
        >
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{t("shell.undoSteps.title")}</DropdownMenuLabel>
        {steps.map((entry, index) => (
          // A long step (#1754) is cut at the menu's width, which can't grow: its tooltip says it
          // whole, on pointing and on the arrow keys' focus, beside the menu, covering no step (#2708).
          <WithTooltip
            key={entry.id}
            tooltip={entry.label}
            whenCut
            side="right"
            sideOffset={TOOLTIP_OFFSET}
          >
            <DropdownMenuItem
              // Everything above the step in focus goes with it.
              className={cn(focused !== null && index < focused && "bg-hover")}
              onFocus={() => setFocused(index)}
              onSelect={() => undoTo?.(entry.id)}
            >
              <span className="truncate">{entry.label}</span>
              {/* pieces: a screen reader's pause between the step's name and its count */}
              <span className="sr-only">, {plural("shell.undoSteps.count", index + 1)}</span>
            </DropdownMenuItem>
          </WithTooltip>
        ))}
        <DropdownMenuSeparator />
        <p aria-hidden className="m-0 px-2 py-1 text-xs text-muted-foreground">
          {focused === null
            ? t("shell.undoSteps.hint")
            : plural("shell.undoSteps.count", focused + 1)}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
