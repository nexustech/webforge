import { vi } from "vitest";
import type { McpApi, McpStatus } from "../../shared/ipc/mcp.js";

/** A paired app that has used its key, not connected now. */
export const CLAUDE = {
  id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
  name: "Claude",
  claimed: true,
  connected: false,
  unaskedUntil: null,
};
/** The key main gives each app it pairs. */
export const KEY = "k".repeat(43);
/** Where AI apps reach {appName}. */
export const ADDRESS = "http://127.0.0.1:51234/mcp";

/** The id main gives the app it pairs. */
export const ADDED_ID = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";

/** A status main may answer with: on, listening at {@link ADDRESS}, with {@link CLAUDE}, but `change`. */
export const statusOf = (change: Partial<McpStatus> = {}): McpStatus => ({
  enabled: true,
  address: ADDRESS,
  moved: false,
  apps: [CLAUDE],
  ...change,
});

/** Main's side of AI apps, changing as asked; each call a spy, and `connect` connects an app. */
export function fakeMcp(start: Partial<McpStatus> = {}) {
  let status = statusOf(start);
  const mcp = {
    status: vi.fn(async () => status),
    setEnabled: vi.fn(async (enabled: boolean) => {
      status = { ...status, enabled, address: enabled ? ADDRESS : null };
      return status;
    }),
    seenMoved: vi.fn<McpApi["seenMoved"]>(async () => null),
    setUnasked: vi.fn(async (id: string, minutes: number | null) => {
      const until = minutes === null ? null : 1_000_000 + minutes * 60_000;
      status = {
        ...status,
        apps: status.apps.map((app) => (app.id === id ? { ...app, unaskedUntil: until } : app)),
      };
      return status;
    }),
    add: vi.fn<McpApi["add"]>(async (name) => {
      const app = {
        id: ADDED_ID,
        name,
        claimed: false,
        connected: false,
        unaskedUntil: null,
      };
      status = { ...status, apps: [...status.apps, app] };
      return { status: "paired", app, key: KEY, address: ADDRESS };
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
