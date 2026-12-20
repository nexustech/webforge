import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import type { McpStatus } from "../../shared/ipc/mcp.js";
import { AiAppsStatus } from "./AiAppsStatus.js";

/** The time the stories show: 14:00 on a fixed day, so its screenshots don't change. */
const STORY_NOW = Date.UTC(2026, 10, 23, 14, 0);

/** AI apps on, with Claude Desktop paired and not connected, but `change`. */
const statusOf = (change: Partial<McpStatus> = {}): McpStatus => ({
  enabled: true,
  address: "http://127.0.0.1:51234/mcp",
  moved: false,
  apps: [
    {
      id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
      name: "Claude Desktop",
      claimed: true,
      connected: false,
      unaskedUntil: null,
      addedWithKey: false,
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

/**
 * A program no listed app names connected, with no app of AI apps connected (AIA-19, #2653): the
 * sign shows it as *Unlisted AI app*.
 */
export const Unlisted: Story = {
  args: { mcp: mcpWith(statusOf({ unlisted: true })) },
};

/** An app working without asking on the open site (5.35, UA-2), for another hour: its own icon. */
export const WorkingWithoutAsking: Story = {
  args: {
    now: () => STORY_NOW,
    mcp: mcpWith(
      statusOf({ apps: CONNECTED.map((app) => ({ ...app, unaskedUntil: STORY_NOW + 3_600_000 })) }),
    ),
  },
};
