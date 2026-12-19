/**
 * The quickest setup of the developer tools that *Add AI app* names (5.13, AIA-13): VS Code's
 * install link and Claude Code's command. Both connect directly (ADR 0021, decision 4), to the
 * app's own address, whose id names its requests: no key (AIA-19).
 */

/** The name each tool lists Webforge's server under. */
export const MCP_SERVER_NAME = "webforge";

/**
 * VS Code's server entry for the app at `address`, its own, as its `vscode:mcp/install` link takes
 * it: the server's fields beside its name.
 */
export const vsCodeServer = (address: string) => ({
  name: MCP_SERVER_NAME,
  type: "http",
  url: address,
});

/** The link that opens {@link vsCodeServer} in VS Code, to install. */
export const vsCodeInstallLink = (address: string): string =>
  `vscode:mcp/install?${encodeURIComponent(JSON.stringify(vsCodeServer(address)))}`;

/** The command that adds Webforge's server at `address`, the app's own, to Claude Code, for every project (`user` scope). */
export const claudeCodeCommand = (address: string): string =>
  `claude mcp add --transport http --scope user ${MCP_SERVER_NAME} ${address}`;
