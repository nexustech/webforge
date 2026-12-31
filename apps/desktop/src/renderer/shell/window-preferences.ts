import type { Preferences } from "../../shared/ipc/prefs.js";
import type { SiteUiState } from "../../shared/ipc/project.js";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import { siteSession } from "../storage/index.js";
import { createPreferencesStore, type PreferencesStore } from "./preferences-store.js";

/**
 * The person's preferences for a site's window, kept through main, with its Design or Content mode
 * (M3), which is remembered with the open site (R9).
 */
export function windowPreferences(
  api: Pick<WebforgeApi, "prefs" | "project">,
  preferences: Preferences,
  uiState: SiteUiState | null | undefined,
): PreferencesStore {
  return createPreferencesStore(
    { preferences, mode: uiState?.editorMode ?? "design" },
    {
      preferences: (change) => api.prefs.set(change),
      mode: async (editorMode) => {
        const kept = await api.project.setUiState(siteSession(), { editorMode });
        if (kept.status === "saved") return "kept";
        // Read-only, or no longer open: nothing the person could do about it, so nothing's said.
        return kept.reason === "unknown" ? "failed" : "can't";
      },
    },
  );
}
