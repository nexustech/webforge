import type { Meta, StoryObj } from "@storybook/react-vite";
import { pressKeepsSizes, takingClicks } from "@webforge/editor-ui/stories";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import { claudeDesktop } from "../../shared/ai-clients/claude-desktop.js";
import type { McpApi, McpStatus } from "../../shared/ipc/mcp.js";
import { AiAppsDialog } from "./AiAppsDialog.js";

/** Where AI apps reach {appName} in the stories. */
const ADDRESS = "http://127.0.0.1:51234/mcp";

/**
 * An app that connects directly, added as `name` with `id`, at its own address (#2665), as `state`
 * says: not connected yet, connected now, or connected before.
 */
const direct = (id: string, name: string, state: "waiting" | "connected" | "idle") => ({
  id,
  name,
  claimed: state !== "waiting",
  connected: state === "connected",
  unasked: false,
  addedWithKey: false,
  address: `${ADDRESS}/${id}`,
});

/** AI apps on, with Claude Desktop connected and Cursor not connected yet. */
const ON: McpStatus = {
  enabled: true,
  address: ADDRESS,
  moved: false,
  lost: false,
  apps: [
    {
      id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
      name: "Claude Desktop",
      claimed: true,
      connected: true,
      unasked: false,
      addedWithKey: false,
      // Its extension holds its address: its row shows none (#2665).
      address: null,
    },
    direct("1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5", "Cursor", "waiting"),
  ],
  unlisted: false,
};

/** Main's side of AI apps, as it is in `status`. */
const mcpWith = (status: McpStatus): McpApi => ({
  status: async () => status,
  setEnabled: async (enabled) => ({ ...status, enabled }),
  add: async () => ({ status: "name-taken" }),
  seen: async () => null,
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

/**
 * Claude Desktop and three apps that connect directly, one with a long name: each of those shows
 * its own address to copy in its row (#2665); Claude Desktop's shows none.
 */
export const Paired: Story = {
  args: {
    mcp: mcpWith({
      ...ON,
      apps: [
        ...ON.apps,
        direct(
          "3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7",
          "Claude Code on the studio laptop in the back office",
          "connected",
        ),
        direct("4f5a6b7c-8d9e-4fa0-b1c2-d3e4f5a6b7c8", "VS Code", "idle"),
      ],
    }),
  },
};

/**
 * An app's own address copied from its row (#2665): its button says so, the others don't. The
 * button and its row keep their size, so nothing moves under the pointer (#2692).
 */
export const AddressCopied: Story = {
  play: async () => {
    const copy = await screen.findByRole("button", { name: "Copy this app's address: Cursor" });
    await pressKeepsSizes(await takingClicks(copy), "Copied", "li");
  },
};

/** The address AI apps reach {appName} at, copied: the same size, Copied in its place (#2692). */
export const AddressLineCopied: Story = {
  play: async () => {
    const line = await screen.findByRole("region", { name: "Address for AI apps" });
    const copy = within(line).getByRole("button", { name: "Copy the address" });
    await pressKeepsSizes(await takingClicks(copy), "Copied", "section");
  },
};

/** Off, as it is at first: nothing can connect, and nothing can be added. */
export const Off: Story = {
  args: {
    mcp: mcpWith({
      enabled: false,
      address: null,
      moved: false,
      lost: false,
      apps: [],
      unlisted: false,
    }),
  },
};

/**
 * An app added with a key before this version (#2653): it connects as *Unlisted AI app* now, so its
 * row says to set it up with its own address, shown under it (#2665), in place of whether it's
 * connected.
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

/**
 * In a site's window (UA-9): each app's *Work without asking on this site*, Claude Desktop's
 * ticked, on until it's unticked, Cursor's not, asking first.
 */
export const WorkingWithoutAsking: Story = {
  args: {
    siteOpen: true,
    mcp: mcpWith({
      ...ON,
      apps: ON.apps.map((app, at) => (at === 0 ? { ...app, unasked: true } : app)),
    }),
  },
};

/**
 * The remembered address was taken: beside the new address, it says so, and that the apps have to
 * be added again (#1624).
 */
export const Moved: Story = { args: { mcp: mcpWith({ ...ON, moved: true }) } };

/** The file of the apps added is damaged (#3165): said above the switch, not that there are none. */
export const Lost: Story = {
  args: {
    mcp: mcpWith({ ...ON, enabled: false, address: null, lost: true, apps: [] }),
  },
};

/** The same once it's turned on, before any is added again. */
export const LostThenOn: Story = {
  args: { mcp: mcpWith({ ...ON, lost: true, apps: [] }) },
};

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
      // Its own address, in its row once its setup is done (#2665); Claude Desktop's extension
      // holds its.
      const app = {
        ...direct(ADDED_ID, name, then),
        ...(kind === claudeDesktop.id ? { address: null } : {}),
      };
      status = { ...from, apps: [...from.apps, app] };
      return { status: "paired", app, address: app.address ?? ADDRESS };
    },
  };
};

/**
 * Adds the app chosen in *Which app?* by `choice`, under the name offered for it, or `name` for one
 * with none.
 */
const addAs = (choice: string, name?: string) => async () => {
  await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Add AI App…" })));
  await userEvent.click(screen.getByRole("radio", { name: choice }));
  if (name !== undefined) await userEvent.type(screen.getByRole("textbox", { name: "Name" }), name);
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  await screen.findByRole("button", { name: "Done" });
};

/** *Add AI app*: the four kinds of app, Claude Desktop first (5.13). */
export const Adding: Story = {
  play: async () => {
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Add AI App…" })));
  },
};

/** Never answers, as main does while it's busy. */
const waits = () => new Promise<never>(() => undefined);

/** They couldn't be read (#3162): said in their place, with Try Again. */
export const Unread: Story = {
  args: { mcp: { ...mcpWith(ON), status: () => Promise.reject(new Error("unread")) } },
  play: async () => {
    await screen.findByRole("button", { name: "Try Again" });
  },
};

/** Being read for more than a moment (#3162). */
export const Reading: Story = {
  args: { mcp: { ...mcpWith(ON), status: waits } },
  play: async () => {
    await screen.findByText("Reading your AI apps…", undefined, { timeout: 5_000 });
  },
};

/** Claude Code being added for more than a moment: Add is busy, and keeps its size (#3162). */
export const AddingBusy: Story = {
  args: { mcp: { ...mcpWith(ON), add: waits } },
  play: async () => {
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Add AI App…" })));
    await userEvent.click(screen.getByRole("radio", { name: "Claude Code" }));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(
      () =>
        expect(screen.getByRole("button", { name: "Add" })).toHaveAttribute("aria-busy", "true"),
      { timeout: 5_000 },
    );
  },
};

/** An app that couldn't be added, in the longest words that say why (#3162). */
export const AddFailed: Story = {
  args: { mcp: { ...mcpWith(ON), add: async () => ({ status: "failed" }) } },
  play: async () => {
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Add AI App…" })));
    await userEvent.click(screen.getByRole("radio", { name: "Claude Code" }));
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByRole("alert");
  },
};

/** VS Code's Install busy for more than a moment (#3162). */
export const Installing: Story = {
  args: { mcp: { ...pairing(), install: waits } },
  play: async () => {
    await addAs("VS Code (GitHub Copilot)")();
    const install = screen.getByRole("button", { name: "Install in VS Code" });
    await userEvent.click(install);
    await waitFor(() => expect(install).toHaveAttribute("aria-busy", "true"), { timeout: 5_000 });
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

/**
 * Claude Code's setup, its address then its command copied: each button keeps its size, and so do
 * the address's list and the command's step, so nothing moves under the pointer (#2692).
 */
export const ClaudeCodeCopied: Story = {
  args: { mcp: pairing() },
  play: async () => {
    await addAs("Claude Code")();
    const address = screen.getByRole("button", { name: "Copy this app's address" });
    await pressKeepsSizes(address, "Copied", "dl");
    const command = screen.getByRole("button", { name: "Copy the add command" });
    await pressKeepsSizes(command, "Copied", "li");
  },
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
    await userEvent.click(
      await takingClicks(screen.findByRole("button", { name: "Remove “Cursor”…" })),
    );
    await screen.findByRole("alertdialog");
  },
};
