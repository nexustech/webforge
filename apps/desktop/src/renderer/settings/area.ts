import { disposers } from "../editor/disposers.js";
import { reportFailure } from "../log.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { ShellArea, StartContext } from "../shell/shell-context.js";
import { registerAppSettings } from "./app-settings.js";
import { registerSettingsHost } from "./register-settings-host.js";

/**
 * Settings (LF-12): File › Settings… and Site › Site Settings…, and the window's one Settings
 * dialog they open, with the app's parts, Interface, Devices, Updates and a line opening AI apps
 * (#752); the site-settings area adds the open site's. Registered once, with the window: the
 * editor's and the start screen's list it alike (#2008).
 */
export const settingsArea: ShellArea<StartContext> = {
  id: "settings",
  register: (ctx) => {
    const { api, settings, preferences, commands, info } = ctx;
    // Whether this build looks for updates by itself, for Settings › Updates to say (#1746).
    let automatic: boolean | undefined;
    void api.updates
      .automatic()
      .then((answer) => {
        automatic = answer;
      })
      // silent: Settings › Updates leaves out whether they come by themselves.
      .catch((error: unknown) => reportFailure("settings.updatesAutomatic", error));
    return disposers(
      // Settings… and Site Settings…, and the dialog they open (#2008: drawn by the window).
      registerSettingsHost(ctx),
      registerAppSettings(settings, {
        preferences,
        openAiApps: () => {
          commands.run(COMMAND_IDS.aiApps);
        },
        appVersion: info.version,
        updatesAutomatic: () => automatic,
      }),
    ).dispose;
  },
};
