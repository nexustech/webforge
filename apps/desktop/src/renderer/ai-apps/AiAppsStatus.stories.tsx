import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import type { McpStatus } from "../../shared/ipc/mcp.js";
import { AiAppsStatus } from "./AiAppsStatus.js";

/** AI apps on, with Claude Desktop paired and not connected, but `change`. */
const statusOf = (change: Partial<McpStatus> = {}): McpStatus => ({
  enabled: true,
  address: "http://127.0.0.1:51234/mcp",
  moved: false,
  lost: false,
  apps: [
    {
      id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
      name: "Claude Desktop",
      claimed: true,
      connected: false,
      unasked: false,
      addedWithKey: false,
      address: null,
    },
  ],
  unlisted: false,
  ...change,
});

/** Main's side of AI apps, answering `status`. */
const mcpWith = (status: McpStatus) => ({ status: async () => status });

/** Claude Desktop, connected. */
const CONNECTED = statusOf().apps.map((app) => ({ ...app, connected: true }));

/**
 * Points at the sign once it shows, so its tooltip says what it names: its icon alone doesn't
 * (UI rules §8.4).
 */
const pointAt = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.hover(await within(canvasElement).findByRole("button"));
  await within(canvasElement.ownerDocument.body).findByRole("tooltip");
};

const meta = {
  title: "Shell/AI apps status",
  component: AiAppsStatus,
  args: { mcp: mcpWith(statusOf({ apps: CONNECTED })), onOpen: () => undefined },
  play: pointAt,
} satisfies Meta<typeof AiAppsStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An app connected (4.9): its name in the tooltip, and a click opens AI apps. */
export const Connected: Story = {};

/** Three apps connected: their names in the tooltip, joined as the language joins a list (#1754). */
export const SeveralConnected: Story = {
  args: {
    mcp: mcpWith(
      statusOf({
        apps: CONNECTED.flatMap((app) =>
          ["Claude Desktop", "Cursor", "VS Code"].map((name, index) => ({
            ...app,
            id: `0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5${index}`,
            name,
          })),
        ),
      }),
    ),
  },
};

/**
 * A program no listed app names connected, with no app of AI apps connected (AIA-19, #2653): the
 * sign shows it as *Unlisted AI app*.
 */
export const Unlisted: Story = {
  args: { mcp: mcpWith(statusOf({ unlisted: true })) },
};

/** An app working without asking on the open site, until it's unticked (UA-9): its own icon. */
export const WorkingWithoutAsking: Story = {
  args: {
    mcp: mcpWith(statusOf({ apps: CONNECTED.map((app) => ({ ...app, unasked: true })) })),
  },
};
