import { createWindowServices } from "../areas.js";
import type { WindowContext } from "../editor/areas.js";
import type { Services } from "../editor/services.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { createPreferencesStore } from "../shell/preferences-store.js";
import { createWindowDialogs } from "../shell/window-dialogs.js";
import { createRecentList } from "../start/recent-list.js";

/**
 * The services the window makes for both area lists (#2006), as App makes them
 * (`createWindowServices`), for a test that draws the editor without the window: made from the real
 * lists, so an editor area gets what the window would give it.
 */
export function windowServicesForTest(
  window: Pick<WindowContext, "api" | "session" | "commands" | "panels">,
): Services<WindowContext> {
  return createWindowServices({
    preferences: createPreferencesStore(),
    settings: createSettingsRegistry(),
    info: { name: "Webforge", version: "0.0.0" },
    siteOpen: true,
    recentSites: createRecentList(window.api.project, "The list couldn't be read."),
    startOver: () => undefined,
    siteUiState: undefined,
    windowDialogs: createWindowDialogs(),
    ...window,
  });
}
