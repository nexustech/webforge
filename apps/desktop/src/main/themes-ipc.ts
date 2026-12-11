import type { IpcMain } from "electron";
import { themesChannels } from "../shared/ipc/themes.js";
import type { AppFeature } from "./app-feature.js";
import { registerDomain } from "./ipc.js";
import type { MyThemes } from "./my-themes.js";

/**
 * Registers the `themes` IPC calls (2.23): My themes, the person's own themes kept on this
 * computer, listed, kept and removed in `themes` (main checks each theme against the model).
 */
export function registerThemesHandlers(
  ipc: Pick<IpcMain, "handle">,
  isTrustedSender: (senderUrl: string) => boolean,
  themes: MyThemes,
): void {
  registerDomain(ipc, isTrustedSender, themesChannels, {
    list: () => themes.list(),
    keep: (theme) => themes.keep(theme),
    remove: (id) => themes.remove(id),
  });
}

/** My themes as a feature (A12): their IPC calls, and their last write finished before Webforge exits. */
export function myThemesFeature(themes: MyThemes): AppFeature {
  return {
    register: (ipc, isTrustedSender) => {
      registerThemesHandlers(ipc, isTrustedSender, themes);
    },
    quit: () => themes.idle(),
  };
}
