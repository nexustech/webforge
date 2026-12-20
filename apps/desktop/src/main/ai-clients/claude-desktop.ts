import type { ClaudeExtensions } from "../ai-apps/claude-extension.js";
import type { ClientInstall } from "./types.js";

/**
 * Claude Desktop's install (ADR 0021): its extension, the bridge with the address and the app's
 * server proof, written and opened for Claude Desktop to install. Removed with the app.
 */
export const claudeDesktopInstall = (
  extensions: Pick<ClaudeExtensions, "install" | "remove">,
): ClientInstall => ({
  install: async ({ proof, ...request }) => {
    // The IPC call installs one only with a proof: a bridge with none couldn't check the server.
    if (proof === null) throw new Error("Claude Desktop's extension needs a proof");
    return (await extensions.install({ ...request, proof })).outcome;
  },
  remove: (appId) => extensions.remove(appId),
});
