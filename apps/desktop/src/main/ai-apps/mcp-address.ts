// Where AI apps reach the MCP server (4.9): apart from the listener, so Settings can say so
// without loading the MCP SDK at start-up (#892).

/** The one address AI apps reach: the literal loopback address, never a name (ADR 0021). */
export const MCP_HOST = "127.0.0.1";

/**
 * The path the server answers. A paired app that connects directly adds its id after it
 * (`/mcp/<id>`), which names its requests (AIA-19, ADR 0021's amendment): it isn't a key.
 */
export const MCP_PATH = "/mcp";

/** A paired app's id in `path` (`/mcp/<id>`), or undefined if `path` names none. */
export const appIdInPath = (path: string): string | undefined =>
  /^\/mcp\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(path)?.[1];

/** The address AI apps reach Webforge at on `port`: an app's own, with its id, for `appId`. */
export const mcpAddress = (port: number, appId?: string): string =>
  `http://${MCP_HOST}:${port}${MCP_PATH}${appId === undefined ? "" : `/${appId}`}`;
