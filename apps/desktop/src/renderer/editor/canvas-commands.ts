import type { CanvasAction, CanvasEngine } from "@webforge/engine";
import type { MessageKey } from "@webforge/i18n";
import { reason, t } from "@webforge/i18n";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import { availability, type CommandRegistry, type MenuId } from "../shell/commands.js";
import { disposers } from "./disposers.js";

/**
 * The canvas's keyboard actions (1.12, 1.30), in the order the Edit menu and command box list
 * them. Their keys are Bootstrap Studio's, from the shortcut standard (F-ED-27).
 */
const CANVAS_COMMANDS: readonly {
  readonly id: CommandId;
  readonly action: CanvasAction;
  readonly label: MessageKey;
  readonly menu?: MenuId;
}[] = [
  {
    id: COMMAND_IDS.duplicate,
    action: "duplicate",
    label: "canvas.duplicate",
    menu: "edit",
  },
  {
    id: COMMAND_IDS.delete,
    action: "delete",
    label: "canvas.delete",
    menu: "edit",
  },
  {
    id: COMMAND_IDS.moveUp,
    action: "moveUp",
    label: "canvas.moveUp.command",
    menu: "edit",
  },
  {
    id: COMMAND_IDS.moveDown,
    action: "moveDown",
    label: "canvas.moveDown.command",
    menu: "edit",
  },
  {
    id: COMMAND_IDS.editText,
    action: "editText",
    label: "canvas.editText",
    menu: "edit",
  },
  {
    id: COMMAND_IDS.clearText,
    action: "clearText",
    label: "canvas.clearText",
  },
  {
    id: COMMAND_IDS.selectParent,
    action: "selectParent",
    label: "canvas.selectParent",
    menu: "edit",
  },
  {
    id: COMMAND_IDS.selectChild,
    action: "selectChild",
    label: "canvas.selectChild",
    menu: "edit",
  },
  {
    id: COMMAND_IDS.selectPreviousSibling,
    action: "selectPreviousSibling",
    label: "canvas.selectPreviousSibling",
  },
  {
    id: COMMAND_IDS.selectNextSibling,
    action: "selectNextSibling",
    label: "canvas.selectNextSibling",
  },
  {
    id: COMMAND_IDS.selectPrevious,
    action: "selectPrevious",
    label: "canvas.selectPrevious",
  },
  {
    id: COMMAND_IDS.selectNext,
    action: "selectNext",
    label: "canvas.selectNext",
  },
];

/** Actions that need a selected element; the select-previous/next actions also start from none. */
const NEEDS_SELECTION: ReadonlySet<CanvasAction> = new Set([
  "duplicate",
  "delete",
  "moveUp",
  "moveDown",
  "editText",
  "clearText",
  "selectParent",
  "selectChild",
  "selectPreviousSibling",
  "selectNextSibling",
]);

/** The edits that act on every selected element while several are (1.31). */
export type BulkCanvasAction = "duplicate" | "delete" | "moveUp" | "moveDown";

const BULK: ReadonlySet<CanvasAction> = new Set(["duplicate", "delete", "moveUp", "moveDown"]);
const isBulk = (action: CanvasAction): action is BulkCanvasAction => BULK.has(action);

/** Text is one element's: off while several are selected (1.31). */
const ONE_ELEMENT: ReadonlySet<CanvasAction> = new Set(["editText", "clearText"]);

/** Actions that change the layout, which Content mode locks (M3); editing text doesn't. */
const CHANGES_LAYOUT: ReadonlySet<CanvasAction> = new Set([
  "duplicate",
  "delete",
  "moveUp",
  "moveDown",
]);

/** What the canvas's commands take besides the registry. */
export type CanvasCommandsDeps = {
  /** The canvas engine, which performs each action on its selected element. */
  readonly engine: CanvasEngine;
  /** Records the canvas's pending edits first. */
  readonly beforeAction: () => void;
  /** Duplicates, deletes or moves every element selected, while several are (1.31). */
  readonly bulk: (action: BulkCanvasAction) => void;
};

/**
 * Registers the canvas's keyboard actions as commands, so the Edit menu, the command box and their
 * shortcuts all reach them: arrows select, Mod+arrows walk the page's tree (parent, child,
 * siblings), Mod+Alt+arrows move, Enter edits text and Backspace empties it (or deletes an element
 * with no text), Mod+D duplicates, Delete and Mod+Backspace delete. Each runs on the canvas's
 * selected element as one undo step; while several are selected, duplicate, delete and the moves go
 * to `bulk`, which acts on all of them (1.31), and editing text is off. Returns a function that
 * removes them, one that enables the ones needing a selection as the selection comes and goes, and
 * one that turns the ones changing the layout (duplicate, delete, move) off while Content mode
 * locks it (M3).
 */
export function registerCanvasCommands(
  registry: CommandRegistry,
  { engine, beforeAction, bulk }: CanvasCommandsDeps,
): {
  readonly remove: () => void;
  readonly setHasSelection: (selected: boolean) => void;
  readonly setLayoutLocked: (locked: boolean) => void;
  /** Whether several elements are selected (1.31). */
  readonly setSeveral: (several: boolean) => void;
} {
  let selected = false;
  let locked = false;
  let several = false;
  const update = () => {
    for (const command of CANVAS_COMMANDS) {
      if (NEEDS_SELECTION.has(command.action)) {
        const layout = CHANGES_LAYOUT.has(command.action);
        const one = ONE_ELEMENT.has(command.action);
        // Why it's off, for the Edit menu, the command box and the Layers toolbar (#1010): with
        // several selected, one that acts on one element asks for one (#2187).
        const why = !selected
          ? reason("shell.disabled.noSelection")
          : layout && locked
            ? reason("shell.disabled.layoutLocked")
            : one && several
              ? reason("shell.disabled.several")
              : undefined;
        registry.update(command.id, availability(why));
      }
    }
  };
  const removers = disposers(
    ...CANVAS_COMMANDS.map((command) =>
      registry.register({
        id: command.id,
        label: t(command.label),
        ...(command.menu === undefined ? {} : { menu: command.menu }),
        ...availability(
          NEEDS_SELECTION.has(command.action) ? reason("shell.disabled.noSelection") : undefined,
        ),
        run: () => {
          beforeAction();
          if (several && isBulk(command.action)) {
            bulk(command.action);
            return;
          }
          // Backspace on an element with no text of its own (a Section, an image) deletes it, as
          // Delete does: a Mac's delete key is Backspace (decision of 23 Oct 2026).
          if (!engine.perform(command.action) && command.action === "clearText" && !locked) {
            engine.perform("delete");
          }
        },
      }),
    ),
  );
  return {
    remove: removers.dispose,
    setHasSelection: (next) => {
      selected = next;
      update();
    },
    setLayoutLocked: (next) => {
      locked = next;
      update();
    },
    setSeveral: (next) => {
      several = next;
      update();
    },
  };
}
