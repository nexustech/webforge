import type { Area, WindowContext } from "../editor/areas.js";
import { reportFailure } from "../log.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { registerAppSettings } from "./app-settings.js";

/**
 * Settings (LF-12): the app's parts, Interface, Devices, Updates and a line opening AI apps (#752), in the
 * window's one Settings dialog, where the site-settings area adds the open site's. Registered
 * once, with the window.
 */
export const settingsArea: Area<WindowContext> = {
  id: "settings",
  register: ({ api, settings, preferences, commands, appVersion }) => {
    // Whether this build looks for updates by itself, for Settings › Updates to say (#1746).
    let automatic: boolean | undefined;
    void api.updates
      .automatic()
      .then((answer) => {
        automatic = answer;
      })
      .catch((error: unknown) => reportFailure("settings.updatesAutomatic", error));
    return registerAppSettings(
      settings,
      preferences,
      () => {
        commands.run(COMMAND_IDS.aiApps);
      },
      appVersion,
      () => automatic,
    );
  },
};
