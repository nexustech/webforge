import { t } from "@webforge/i18n";
import { shownTheme } from "../../shared/editor-theme.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { computerDark, onComputerThemeChange } from "../startup.js";
import { COMMAND_IDS } from "./command-ids.js";
import type { CommandRegistry } from "./commands.js";
import type { PreferencesStore } from "./preferences-store.js";

/** Each toggle's label for the preferences as they are: what running it will do. */
function labels(preferences: PreferencesStore, page: Pick<Window, "matchMedia">) {
  const { mode, preferences: chosen } = preferences.getState();
  return {
    // The other of the two shown: a person following the computer sees the computer's (#1169).
    [COMMAND_IDS.theme]:
      shownTheme(chosen.theme, computerDark(page)) === "dark"
        ? t("command.lightAppearance")
        : t("command.darkAppearance"),
    [COMMAND_IDS.editorMode]:
      mode === "design" ? t("command.contentMode") : t("command.designMode"),
    [COMMAND_IDS.editorLevel]:
      chosen.editorLevel === "simple" ? t("command.advancedMode") : t("command.simpleMode"),
  };
}

/**
 * View › Use Light/Dark Appearance (the editor's look, not the site's theme), Switch to
 * Design/Content Mode, and Use Simple/Advanced Mode (T2: per person). Each is registered once; its
 * label says what it will do, set again as the preferences or the computer's appearance change
 * (#2007). Returns what removes them and stops following.
 */
export function registerViewToggles(
  commands: Pick<CommandRegistry, "register" | "update">,
  preferences: PreferencesStore,
  page: Pick<Window, "matchMedia">,
): () => void {
  let shown = labels(preferences, page);
  const relabel = () => {
    const next = labels(preferences, page);
    for (const id of [COMMAND_IDS.theme, COMMAND_IDS.editorMode, COMMAND_IDS.editorLevel]) {
      if (next[id] !== shown[id]) commands.update(id, { label: next[id] });
    }
    shown = next;
  };
  return disposers(
    commands.register({
      id: COMMAND_IDS.theme,
      label: shown[COMMAND_IDS.theme],
      menu: "view",
      // The other of the two shown, chosen: a person following the computer leaves it (#1169).
      run: () => {
        const { theme } = preferences.getState().preferences;
        const dark = shownTheme(theme, computerDark(page)) === "dark";
        preferences.change({ theme: dark ? "light" : "dark" });
      },
    }),
    commands.register({
      id: COMMAND_IDS.editorMode,
      label: shown[COMMAND_IDS.editorMode],
      menu: "view",
      run: () =>
        preferences.changeMode(preferences.getState().mode === "design" ? "content" : "design"),
    }),
    commands.register({
      id: COMMAND_IDS.editorLevel,
      label: shown[COMMAND_IDS.editorLevel],
      menu: "view",
      run: () => {
        const { editorLevel } = preferences.getState().preferences;
        preferences.change({ editorLevel: editorLevel === "simple" ? "advanced" : "simple" });
      },
    }),
    preferences.subscribe(relabel),
    onComputerThemeChange(page, relabel),
  ).dispose;
}

/** The View menu's three toggles (#2007), which App registered as it drew. */
export const viewTogglesArea: Area<WindowContext> = {
  id: "viewToggles",
  register: ({ commands, preferences }) => registerViewToggles(commands, preferences, window),
};
