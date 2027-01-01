import { vi } from "vitest";
import { claudeDesktop } from "../../shared/ai-clients/claude-desktop.js";
import type { McpApi, McpStatus } from "../../shared/ipc/mcp.js";

/** Where AI apps reach {appName}. */
export const ADDRESS = "http://127.0.0.1:51234/mcp";

/**
 * A paired app that has connected before, not connected now: Claude Desktop, whose extension holds
 * its address, so its row shows none (#2665).
 */
export const CLAUDE = {
  id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
  name: "Claude",
  claimed: true,
  connected: false,
  unasked: false,
  addedWithKey: false,
  address: null,
};

/** The id main gives the app it pairs. */
export const ADDED_ID = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";

/** The app main pairs' own address, with its id (AIA-19): what one that connects directly is given. */
export const ADDED_ADDRESS = `${ADDRESS}/${ADDED_ID}`;

/** An app named `name` that connects directly, with `id`, at its own address (#2665). */
export const direct = (id: string, name: string) => ({
  ...CLAUDE,
  id,
  name,
  address: `${ADDRESS}/${id}`,
});

/** A status main may answer with: on, listening at {@link ADDRESS}, with {@link CLAUDE}, but `change`. */
export const statusOf = (change: Partial<McpStatus> = {}): McpStatus => ({
  enabled: true,
  address: ADDRESS,
  moved: false,
  lost: false,
  apps: [CLAUDE],
  unlisted: false,
  ...change,
});

/** Main's side of AI apps, changing as asked; each call a spy, and `connect` connects an app. */
export function fakeMcp(start: Partial<McpStatus> = {}) {
  let status = statusOf(start);
  // Each app's own address, given back to its row while AI apps listens.
  const own = new Map(status.apps.map((app) => [app.id, app.address]));
  const mcp = {
    status: vi.fn(async () => status),
    setEnabled: vi.fn(async (enabled: boolean) => {
      // Off, nothing listens: no app has an address either.
      status = {
        ...status,
        enabled,
        address: enabled ? ADDRESS : null,
        apps: status.apps.map((app) => ({
          ...app,
          address: enabled ? (own.get(app.id) ?? null) : null,
        })),
      };
      return status;
    }),
    seen: vi.fn<McpApi["seen"]>(async () => null),
    setUnasked: vi.fn<McpApi["setUnasked"]>(async (_sessionId, id, on) => {
      status = {
        ...status,
        apps: status.apps.map((app) => (app.id === id ? { ...app, unasked: on } : app)),
      };
      return status;
    }),
    add: vi.fn<McpApi["add"]>(async (name, kind) => {
      // Its row's: none for Claude Desktop, whose extension holds its address (#2665).
      const app = {
        ...direct(ADDED_ID, name),
        claimed: false,
        ...(kind === claudeDesktop.id ? { address: null } : {}),
      };
      own.set(app.id, app.address);
      status = { ...status, apps: [...status.apps, app] };
      // Claude Desktop's extension reaches the server's own address; any other app its own (AIA-19).
      return { status: "paired", app, address: app.address ?? ADDRESS };
    }),
    install: vi.fn<McpApi["install"]>(async () => ({ status: "opened" })),
    remove: vi.fn(async (id: string) => {
      status = { ...status, apps: status.apps.filter((app) => app.id !== id) };
      return status;
    }),
  } satisfies McpApi;
  return {
    mcp,
    connect: (id: string) => {
      status = {
        ...status,
        apps: status.apps.map((app) => (app.id === id ? { ...app, connected: true } : app)),
      };
    },
  };
}
