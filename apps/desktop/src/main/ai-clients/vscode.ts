import { vsCodeInstallLink } from "../../shared/mcp-setup.js";
import type { ClientInstall } from "./types.js";

/**
 * VS Code's install (5.13, AIA-13): its link to add Webforge's server at the app's own address,
 * which names it (AIA-19). It throws when nothing opens `vscode:` links.
 */
export const vsCodeInstall = (openExternal: (url: string) => Promise<void>): ClientInstall => ({
  install: async ({ address }) => {
    await openExternal(vsCodeInstallLink(address));
    return "opened";
  },
});
