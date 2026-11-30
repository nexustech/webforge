import type { Meta, StoryObj } from "@storybook/react-vite";
import { Loading } from "./loading.js";

// The editor's one busy state (#1745). Its stories run with reduced motion, as the visual check's
// screenshots are taken (#1493): the spinner stands still, and still shows.
const meta = {
  title: "Base/Loading",
  component: Loading,
  parameters: { layout: "centered" },
  args: { children: "Opening your site…" },
} satisfies Meta<typeof Loading>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What's going on, with the spinner: the canvas's cover, a site opening. */
export const Text: Story = {};

/** How far it's got, where the count is known: a Media import. */
export const WithCount: Story = {
  args: { children: "Adding pictures…", count: { done: 3, total: 20 } },
};
