import type { EditorLevel } from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import type { ClipboardApi } from "../../shared/ipc/clipboard.js";
import { disposers } from "../editor/disposers.js";
import type { SharedPlace } from "../editor/shared-confirmations.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import { type ClipboardSession, copySelected, pasteElements } from "./element-clipboard.js";

/** How many elements `ui` has selected, as Cut and Copy count them (1.31): they act on one. */
export function selectionCount(ui: {
  readonly nodeId: string | null;
  readonly others?: readonly string[] | undefined;
}): "none" | "one" | "several" {
  if (ui.nodeId === null) return "none";
  return (ui.others ?? []).length > 0 ? "several" : "one";
}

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
  clipboard: Pick<ClipboardApi, "write" | "read">,
  beforeAction: () => void,
  notify: (message: string) => void,
  /** Asks before Cut removes an element from the shared Header or Footer (D7). */
  confirmSharedCut?: (item: string, place: SharedPlace) => Promise<boolean>,
  /** Simple or Advanced mode (F-ED-11): a paste in Simple mode leaves out Custom Code (#649). */
  level: () => EditorLevel = () => "simple",
): {
  readonly remove: () => void;
  /** How many elements are selected: Cut and Copy act on one (1.31), and say why not (#2187). */
  readonly setSelection: (selected: "none" | "one" | "several") => void;
  readonly setLayoutLocked: (locked: boolean) => void;
} {
  // From the selection as it is now, several included (#2251), as `area.ts` sends it on.
  let selected = selectionCount(session.ui.getState());
  let locked = false;
  // Why each is off, if it is: nothing to copy, more than one, or Content mode's lock (M3) on a
  // change.
  const noSelection = () =>
    selected === "one"
      ? undefined
      : reason(selected === "none" ? "shell.disabled.noSelection" : "shell.disabled.several");
  const lockedOut = () => (locked ? reason("shell.disabled.layoutLocked") : undefined);
  const removers = disposers(
    registry.register({
      id: "edit.cut",
      label: t("edit.cut"),
      menu: "edit",
      ...availability(noSelection()),
      run: async () => {
        beforeAction();
        await copySelected(session, clipboard, notify, true, confirmSharedCut);
      },
    }),
    registry.register({
      id: "edit.copy",
      label: t("edit.copy"),
      menu: "edit",
      ...availability(noSelection()),
      run: async () => {
        beforeAction();
        await copySelected(session, clipboard, notify);
      },
    }),
    registry.register({
      id: "edit.paste",
      label: t("edit.paste"),
      menu: "edit",
      run: async () => {
        beforeAction();
        await pasteElements(session, clipboard, notify, false, level());
      },
    }),
    registry.register({
      id: COMMAND_IDS.pasteLinked,
      label: t("edit.pasteLinked"),
      menu: "edit",
      run: async () => {
        beforeAction();
        await pasteElements(session, clipboard, notify, true, level());
      },
    }),
  );
  const update = () => {
    registry.update("edit.cut", availability(noSelection() ?? lockedOut()));
    registry.update("edit.copy", availability(noSelection()));
    registry.update("edit.paste", availability(lockedOut()));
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
