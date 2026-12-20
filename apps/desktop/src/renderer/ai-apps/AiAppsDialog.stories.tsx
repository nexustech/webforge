import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent } from "storybook/test";
import type { McpApi, McpStatus } from "../../shared/ipc/mcp.js";
import { AiAppsDialog } from "./AiAppsDialog.js";

/** AI apps on, with one app connected and one not connected yet. */
const ON: McpStatus = {
  enabled: true,
  address: "http://127.0.0.1:51234/mcp",
  moved: false,
  apps: [
    {
      id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
      name: "Claude Desktop",
      claimed: true,
      connected: true,
      unaskedUntil: null,
      addedWithKey: false,
    },
    {
      id: "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5",
      name: "Cursor",
      claimed: false,
      connected: false,
      unaskedUntil: null,
      addedWithKey: false,
    },
  ],
  unlisted: false,
};

/** Main's side of AI apps, as it is in `status`. */
const mcpWith = (status: McpStatus): McpApi => ({
  status: async () => status,
  setEnabled: async (enabled) => ({ ...status, enabled }),
  add: async () => ({ status: "name-taken" }),
  seenMoved: async () => null,
  setUnasked: async () => status,
  install: async () => ({ status: "opened" }),
  remove: async () => status,
});

const meta = {
  title: "Dialogs/AI apps",
  component: AiAppsDialog,
  tags: ["full-window"],
  args: {
    open: true,
    mcp: mcpWith(ON),
    copyText: async () => null,
    notify: () => undefined,
    onClose: () => undefined,
  },
} satisfies Meta<typeof AiAppsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Two paired apps: one connected now, one not connected yet. */
export const Paired: Story = {};

/** Off, as it is at first: nothing can connect, and nothing can be added. */
export const Off: Story = {
  args: {
    mcp: mcpWith({ enabled: false, address: null, moved: false, apps: [], unlisted: false }),
  },
};

/**
 * An app added with a key before this version (#2653): it connects as *Unlisted AI app* now, so its
 * row says to remove it and add it again, in place of whether it's connected.
 */
export const AddedWithKey: Story = {
  args: {
    mcp: mcpWith({
      ...ON,
      apps: ON.apps.map((app, at) =>
        at === 1 ? { ...app, claimed: true, addedWithKey: true } : app,
      ),
    }),
  },
};

/** The time the stories show: 14:00 on a fixed day, so its screenshots don't change. */
const STORY_NOW = Date.UTC(2026, 10, 23, 14, 0);

/**
 * In a site's window (5.35, UA-2): each app's *Work without asking*, Claude Desktop's on until an
 * hour from now, Cursor's asking first.
 */
export const WorkingWithoutAsking: Story = {
  args: {
    siteOpen: true,
    now: () => STORY_NOW,
    mcp: mcpWith({
      ...ON,
      apps: ON.apps.map((app, at) =>
        at === 0 ? { ...app, unaskedUntil: STORY_NOW + 3_600_000 } : app,
      ),
    }),
  },
};

/**
 * The remembered address was taken: beside the new address, it says so, and that the apps have to
 * be added again (#1624).
 */
export const Moved: Story = { args: { mcp: mcpWith({ ...ON, moved: true }) } };

/** On, but no port could be had: no address, and it says nothing can connect (#1624). */
export const NotListening: Story = {
  args: { mcp: mcpWith({ ...ON, address: null, apps: [] }) },
  // Said once a second status has no address either (#1624), so not while it's still starting.
  play: async () => {
    await screen.findByRole("alert", undefined, { timeout: 5_000 });
  },
};

/** What becomes of an app paired in a story (#1245): it waits, or connects. */
type Then = "waiting" | "connected";

/** The id main gives the app it pairs in a story. */
const ADDED_ID = "2d3e4f5a-6b7c-4d8e-9fa0-b1c2d3e4f5a6";

/**
 * Main's side of AI apps, pairing every app it's asked to and then listing it as `then` says:
 * waiting for it to connect, or connected. One that connects directly gets its own address, with
 * its id (AIA-19); Claude Desktop's extension the server's.
 */
const pairing = (then: Then = "waiting", from: McpStatus = ON): McpApi => {
  let status = from;
  return {
    ...mcpWith(from),
    status: async () => status,
    add: async (name, kind) => {
      const app = {
        id: ADDED_ID,
        name,
        claimed: then === "connected",
        connected: then === "connected",
        unaskedUntil: null,
        addedWithKey: false,
      };
      status = { ...from, apps: [...from.apps, app] };
      const address = from.address ?? "";
      return {
        status: "paired",
        app,
        address: kind === "claude" ? address : `${address}/${ADDED_ID}`,
      };
    },
  };
};

/**
 * Adds the app chosen in *Which app?* by `choice`, under the name offered for it, or `name` for one
 * with none.
 */
const addAs = (choice: string, name?: string) => async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Add AI App…" }));
  await userEvent.click(screen.getByRole("radio", { name: choice }));
  if (name !== undefined) await userEvent.type(screen.getByRole("textbox", { name: "Name" }), name);
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  await screen.findByRole("button", { name: "Done" });
};

/** *Add AI app*: the four kinds of app, Claude Desktop first (5.13). */
export const Adding: Story = {
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Add AI App…" }));
  },
};

/** Claude Desktop added (4.9): its two steps and *Install in Claude Desktop*; no key (AIA-19). */
export const ClaudeDesktopAdded: Story = {
  // Without the Claude Desktop already added: there's only ever one (#2653).
  args: {
    mcp: pairing("waiting", {
      ...ON,
      apps: ON.apps.filter((app) => app.name !== "Claude Desktop"),
    }),
  },
  play: addAs("Claude Desktop"),
};

/**
 * Claude Code added (5.13, #1245): its own address, and two steps, the first with the command that
 * adds it, to copy; waiting for it, for as long as it takes (AIA-19).
 */
export const ClaudeCodeAdded: Story = {
  args: { mcp: pairing() },
  play: addAs("Claude Code"),
};

/** Claude Code connected, while the dialog is still open (#1245). */
export const ClaudeCodeConnected: Story = {
  args: { mcp: pairing("connected") },
  play: addAs("Claude Code"),
};

/** VS Code added: its two steps, and *Install in VS Code* (5.13). */
export const VsCodeAdded: Story = {
  args: { mcp: pairing() },
  play: addAs("VS Code (GitHub Copilot)"),
};

/** Another app added: its own address to give it, where it goes, and what it risks (AIA-19). */
export const OtherAppAdded: Story = {
  args: { mcp: pairing() },
  play: addAs("Another app", "Cursor"),
};

/** Removing an app asks first: it's cut off, and its pairing gone for good, so the button is red (#1445). */
export const Removing: Story = {
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Remove “Cursor”…" }));
    await screen.findByRole("alertdialog");
  },
};
