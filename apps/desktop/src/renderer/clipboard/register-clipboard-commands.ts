import type { EditorLevel } from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import type { ClipboardApi } from "../../shared/ipc/clipboard.js";
import { disposers } from "../editor/disposers.js";
import { countRefusal, selectionCount } from "../editor/selection.js";
import type { SharedPlace } from "../editor/shared-confirmations.js";
import type { Notify, PasteSource } from "../media/index.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import { type ClipboardSession, copySelected, pasteElements } from "./element-clipboard.js";

/** What registering the clipboard's commands takes besides the registry and the session. */
export type ClipboardCommandsDeps = {
  /** The system clipboard, through main. */
  readonly clipboard: Pick<ClipboardApi, "write"> & PasteSource;
  /** Records the canvas's pending edits first. */
  readonly beforeAction: () => void;
  /** Says what a command did, or why it did nothing. */
  readonly notify: Notify;
  /** Asks before Cut removes an element from the shared Header or Footer (D7). */
  readonly confirmSharedCut: (item: string, place: SharedPlace) => Promise<boolean>;
  /** Simple or Advanced mode (F-ED-11): a paste in Simple mode leaves out Custom Code (#649). */
  readonly level: () => EditorLevel;
};

/**
 * Registers Cut, Copy, Paste and Paste as Linked Copy (F-ED-23) for sections and elements (1.25)
 * in the Edit menu and the command box, with their usual shortcuts. In a text field or editable text, or with text selected, the
 * shortcuts stay the text's. Cut and Copy need a selected element; Cut and Paste change the
 * layout, so Content mode's lock (M3) turns them off. Returns a function that removes them, and
 * ones that follow the selection and the lock.
 */
export function registerClipboardCommands(
  registry: CommandRegistry,
  session: ClipboardSession,
  { clipboard, beforeAction, notify, confirmSharedCut, level }: ClipboardCommandsDeps,
): {
  readonly remove: () => void;
  /** How many elements are selected: Cut and Copy act on one (1.31), and say why not (#2187). */
  readonly setSelection: (selected: "none" | "one" | "several") => void;
  readonly setLayoutLocked: (locked: boolean) => void;
} {
  // From the selection as it is now, several included (#2251), as `area.ts` sends it on.
  let selected = selectionCount(session.ui.getState());
  let locked = false;
  // Text typed while a slow paste is read is recorded before it's placed, so it's known of.
  const source: PasteSource = {
    read: async () => {
      const read = await clipboard.read();
      beforeAction();
      return read;
    },
  };
  // Why each is off, if it is: nothing to copy, more than one, or Content mode's lock (M3) on a
  // change.
  const noSelection = () => countRefusal(selected);
  const lockedOut = () => (locked ? reason("shell.disabled.layoutLocked") : undefined);
  const removers = disposers(
    registry.register({
      id: COMMAND_IDS.cut,
      label: t("edit.cut"),
      menu: "edit",
      ...availability(noSelection()),
      run: async () => {
        beforeAction();
        await copySelected(session, clipboard, notify, { confirmShared: confirmSharedCut });
      },
    }),
    registry.register({
      id: COMMAND_IDS.copy,
      label: t("edit.copy"),
      menu: "edit",
      ...availability(noSelection()),
      run: async () => {
        beforeAction();
        await copySelected(session, clipboard, notify);
      },
    }),
    registry.register({
      id: COMMAND_IDS.paste,
      label: t("edit.paste"),
      menu: "edit",
      run: async () => {
        beforeAction();
        await pasteElements(session, source, notify, false, level());
      },
    }),
    registry.register({
      id: COMMAND_IDS.pasteLinked,
      label: t("edit.pasteLinked"),
      menu: "edit",
      run: async () => {
        beforeAction();
        await pasteElements(session, source, notify, true, level());
      },
    }),
  );
  const update = () => {
    registry.update(COMMAND_IDS.cut, availability(noSelection() ?? lockedOut()));
    registry.update(COMMAND_IDS.copy, availability(noSelection()));
    registry.update(COMMAND_IDS.paste, availability(lockedOut()));
    registry.update(COMMAND_IDS.pasteLinked, availability(lockedOut()));
  };
  return {
    remove: () => {
      removers.dispose();
    },
    setSelection: (next) => {
      selected = next;
      update();
    },
    setLayoutLocked: (next) => {
      locked = next;
      update();
    },
  };
}
