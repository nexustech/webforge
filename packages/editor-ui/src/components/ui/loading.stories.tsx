import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS, Loading } from "./loading.js";

// The editor's one busy state (#1745). Its stories run with reduced motion, as the visual check's
// screenshots are taken (#1493): the spinner stands still, and still shows.
const meta = {
  title: "Base/Loading",
  component: Loading,
  parameters: { layout: "centered" },
  args: { children: "Opening your site…" },
  // It shows once the work has gone on for the one delay.
  play: async ({ canvasElement }) => {
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS));
    for (let tries = 0; tries < 50; tries++) {
      if (canvasElement.querySelector('[role="status"] svg') !== null) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("Loading never showed");
  },
} satisfies Meta<typeof Loading>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What's going on, with the spinner: the canvas's cover, a site opening. */
export const Text: Story = {};

/** How far it's got, where the count is known: a Media import. */
export const WithCount: Story = {
  args: { children: "Adding 3 of 20 pictures…", count: { done: 3, total: 20 } },
};
