import { t } from "@webforge/i18n";
import type { StoreApi } from "zustand/vanilla";
import { disposers } from "../editor/disposers.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { CommandRegistry } from "../shell/commands.js";
import type { PanelRegistry } from "../shell/panels.js";
import { THEME_PANEL_ID } from "./register-theme-panel.js";
import type { StudioState } from "./studio/studio-state.js";

/**
 * Site › Show Theme Tab (#452, #1016, #1457), which shows the Theme tab, opening the right column if it's closed,
 * so the site's theme is found from the menu bar, the command box and the shortcut sheet too; and
 * Site › Theme Studio… (2.3b), which opens Theme Studio, drawn by the window whatever the panels
 * show. Returns a function that removes them.
 */
export function registerThemeCommands(
  commands: CommandRegistry,
  panels: PanelRegistry,
  studio: StoreApi<StudioState>,
): () => void {
  const removeShow = commands.register({
    id: COMMAND_IDS.showTheme,
    label: t("theme.show"),
    menu: "site",
    run: () => panels.show(THEME_PANEL_ID),
  });
  const removeStudio = commands.register({
    id: COMMAND_IDS.themeStudio,
    label: t("theme.studio.command"),
    menu: "site",
    run: () => studio.setState({ open: true }),
  });
  return disposers(removeShow, removeStudio).dispose;
}
