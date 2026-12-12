import { disposers } from "../editor/disposers.js";
import { registerHelpCommands } from "../help/HelpCommands.js";
import { registerAbout } from "./AboutDialog.js";
import { registerDiagnostics } from "./diagnostics-command.js";
import { registerLicences } from "./OpenSourceLicences.js";
import { registerShortcutSheet } from "./ShortcutSheet.js";
import type { ShellArea } from "./shell-context.js";

/**
 * The Help menu's own items (#2007): {appName} Help and the help pages, About {appName}, Open-Source
 * Licences, Keyboard Shortcuts and Diagnostics, which App drew and registered itself. Their order in
 * the menu is `menu-groups.ts`'.
 */
export const shellArea: ShellArea = {
  id: "shell",
  register: ({ api, commands, windowDialogs, info, siteOpen }) => {
    const ctx = { commands, windowDialogs };
    return disposers(
      registerHelpCommands(commands, api.help),
      registerAbout(ctx, info),
      registerLicences(ctx, api.app),
      registerShortcutSheet(ctx, siteOpen),
      registerDiagnostics(ctx, api.app),
    ).dispose;
  },
};
