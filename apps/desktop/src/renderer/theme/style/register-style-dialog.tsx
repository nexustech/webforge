import { t } from "@webforge/i18n";
import type { StoreApi } from "zustand/vanilla";
import { ownLookRefusal } from "../../clipboard/index.js";
import { disposers } from "../../editor/disposers.js";
import type { ItemCssServices } from "../../editor/editing/ItemCssView.js";
import type { EditorSession } from "../../editor/editor-session.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { availability, type CommandRegistry, untilFirstUpdate } from "../../shell/commands.js";
import { followLayoutLock, type PreferencesStore } from "../../shell/preferences-store.js";
import type { WindowDialogRegistry } from "../../shell/window-dialogs.js";
import type { ThemeAsks } from "../theme-edits.js";
import { StyleDialog, type StylePreviews } from "./StyleDialog.js";
import { openStyle, styledItem } from "./style-apply.js";
import type { StyleDialogState } from "./style-state.js";

/** What registering *Style this ‹kind›…* takes besides the window's dialogs and the session. */
type StyleDialogDeps = {
  /** The command palette and menus, where its command goes. */
  readonly commands: CommandRegistry;
  /** The editor level, Content mode's lock and the person's choices. */
  readonly preferences: PreferencesStore;
  /** Whether it's open, and what it's choosing. */
  readonly state: StoreApi<StyleDialogState>;
  readonly asks: ThemeAsks;
  readonly itemPreviews: StylePreviews;
  /** The worker and clipboard for the *CSS* tab in Advanced mode (3.14). */
  readonly itemCss: Omit<ItemCssServices, "onOpenStylesheet">;
};

/**
 * *Style this ‹kind›…* (3.13a, CT-2): the window's dialog, and its command in the Edit menu and the
 * command box, which the Style tab's button, the quick actions and the element menu run. Named for
 * the selected item's kind; off with nothing selected that has a look, with several selected, and
 * in Content mode (M3), which has no Style tab. While it's open it holds others' changes to the
 * site (AI apps', F-AI-1), so its steps are all its own. Returns a function that removes them.
 */
export function registerStyleDialog(
  dialogs: WindowDialogRegistry,
  session: EditorSession,
  { commands, preferences, state, asks, itemPreviews, itemCss }: StyleDialogDeps,
): () => void {
  // The CSS tab points at the Stylesheet panel (3.14, 6.8), through its command.
  const css: ItemCssServices = {
    ...itemCss,
    onOpenStylesheet: () => void commands.run(COMMAND_IDS.stylesheet),
  };
  function Style() {
    return (
      <StyleDialog
        session={session}
        state={state}
        preferences={preferences}
        asks={asks}
        itemPreviews={itemPreviews}
        itemCss={css}
      />
    );
  }
  let locked = false;
  // What the command was last set to: set again only when that changes, not on every keystroke.
  let last = "";
  const update = () => {
    // Named for the kind in Content mode too, as Apply Look's commands are, and off there.
    const item = styledItem(session);
    const label =
      item === undefined
        ? t("style.command.any")
        : t("style.command", { item: item.component.label });
    // None exactly when it can act: one selected, of a kind with a look, not locked (#2187).
    const off = ownLookRefusal(
      session.history.document.getState(),
      session.library,
      session.ui.getState(),
      locked,
    );
    if (`${label}:${off}` === last) return;
    last = `${label}:${off}`;
    commands.update(COMMAND_IDS.styleThis, { ...availability(off), label });
  };
  // While it's open, nothing but the person changes the site (AI apps wait, F-AI-1): every step
  // since it opened is its own, to merge or take back.
  let release: (() => void) | undefined;
  const follow = ({ open }: StyleDialogState) => {
    if (open && release === undefined) release = session.hold();
    if (!open && release !== undefined) {
      release();
      release = undefined;
    }
  };
  const removers = disposers(
    state.subscribe(follow),
    () => follow({ ...state.getState(), open: false }),
    dialogs.register({
      id: "styleThis",
      component: Style,
      close: () => state.setState({ open: false }),
    }),
    commands.register({
      id: COMMAND_IDS.styleThis,
      label: t("style.command.any"),
      menu: "edit",
      ...untilFirstUpdate(),
      run: () => {
        if (locked || styledItem(session) === undefined || state.getState().open) return;
        state.setState({ open: true, since: openStyle(session), scope: "this" });
      },
    }),
    session.ui.subscribe(update),
    session.history.document.subscribe(update),
    followLayoutLock(preferences, (next) => {
      locked = next;
      update();
    }),
  );
  update();
  return () => {
    removers.dispose();
  };
}
