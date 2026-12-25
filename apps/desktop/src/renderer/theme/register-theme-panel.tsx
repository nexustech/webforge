import { t } from "@webforge/i18n";
import { PaletteIcon } from "lucide-react";
import type { StoreApi } from "zustand/vanilla";
import type { FontsApi } from "../../shared/ipc/fonts.js";
import { disposers } from "../editor/disposers.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { OwnThemes } from "../editor/own-themes.js";
import type { PanelRegistry } from "../shell/panels.js";
import type { StudioState } from "./studio/studio-state.js";
import { ThemePanel } from "./ThemePanel.js";
import type { ThemeSiteWide } from "./theme-edits.js";
import { createThemeTabState, revealField } from "./theme-tab-state.js";

/** What the Theme tab asks with, opens, lists and reads, as the window gives them. */
export type ThemePanelDeps = {
  readonly siteWide: ThemeSiteWide;
  readonly studio: StoreApi<StudioState>;
  readonly ownThemes: OwnThemes;
  /** The computer's fonts for the font picker: the preload API's (#668). */
  readonly fonts: () => FontsApi;
};

/** The Theme tab's id, which Site › Show Theme Tab shows. */
export const THEME_PANEL_ID = "theme";

/**
 * Adds the Theme tab to the right column, after Site (2.3a, ADR 0008), the same in Simple and
 * Advanced mode (TS-20). Another theme is asked about first with `siteWide` (D7). The tab has a button that opens
 * `studio`, Theme Studio (2.3b), which the window draws. It lists `ownThemes`, My themes, first and
 * keeps built-in themes read-only (2.23). A group stays folded or open as the person left it until
 * the window closes.
 *
 * A request to show it can name what to reveal (CT-3, the Edit panel's provenance): a field of the
 * tab, which it scrolls to and focuses, or `look:‹type›`, a kind's look, which Theme Studio's
 * Components shows. Returns a function that removes it.
 */
export function registerThemePanel(
  panels: PanelRegistry,
  session: EditorSession,
  { siteWide, studio, ownThemes, fonts }: ThemePanelDeps,
): () => void {
  // Here, not in the tab, which may be hidden when a field is asked for.
  const state = createThemeTabState();
  const stop = panels.onShow((id, target) => {
    if (id !== THEME_PANEL_ID || target === undefined) return;
    if (target.startsWith(LOOK)) {
      const kind = target.slice(LOOK.length);
      // A change in Components is written as its field is left, and Theme Studio writes a run
      // still open as it closes (M1): nothing waits, so the kind shows at once.
      studio.setState({ open: true, section: "components", kind });
    } else {
      revealField(state, target);
    }
  });
  /** The tab on this window's site. */
  function Theme() {
    return (
      <ThemePanel
        session={session}
        siteWide={siteWide}
        studio={studio}
        ownThemes={ownThemes}
        state={state}
        fonts={fonts}
      />
    );
  }
  const remove = panels.register({
    id: THEME_PANEL_ID,
    slot: "right.bottom",
    title: t("theme.panelTitle"),
    icon: PaletteIcon,
    component: Theme,
  });
  return disposers(remove, stop).dispose;
}

/** What a request to show the Theme tab starts with to show a kind's look instead (CT-3). */
const LOOK = "look:";
