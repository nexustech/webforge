import { EDITOR_AREAS, WINDOW_AREAS } from "../areas.js";
import type { WindowContext } from "../editor/areas.js";
import { createServices, type Services } from "../editor/services.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { createPreferencesStore } from "../shell/preferences-store.js";
import { createWindowDialogs } from "../shell/window-dialogs.js";

/** What a test gives the window: its own registries, the rest as a new window has them. */
export type WindowForTest = Pick<WindowContext, "api" | "session" | "commands" | "panels"> &
  Partial<Omit<WindowContext, "use">>;

/**
 * The services the window makes for both area lists (#2006), as App makes them, for a test that
 * draws the editor without the window: made from the real lists, so an editor area gets what the
 * window would give it.
 */
export function windowServicesForTest(window: WindowForTest): Services<WindowContext> {
  return createServices<WindowContext>([...WINDOW_AREAS, ...EDITOR_AREAS], {
    preferences: createPreferencesStore(),
    settings: createSettingsRegistry(),
    appVersion: "0.0.0",
    siteUiState: undefined,
    windowDialogs: createWindowDialogs(),
    ...window,
  });
}
