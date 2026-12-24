import type { Meta, StoryObj } from "@storybook/react-vite";
import { takingClicks } from "@webforge/editor-ui/stories";
import { screen, userEvent } from "storybook/test";
import { AssistantExamplesDialog } from "./AssistantExamplesDialog.js";

// Things You Can Ask (5.21, OL-8): example requests for the assistant by topic, each with Try It,
// opened from the Assistant panel and from Help.
const meta = { title: "Assistant/Things You Can Ask", tags: ["full-window"] } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const dialog = () => (
  <AssistantExamplesDialog open onOpenChange={() => undefined} onTry={() => undefined} />
);

/** Every example, by topic. */
export const Examples: Story = { render: dialog };

/** A search, which leaves the topics with an example that matches: the theme's animation (5.48). */
export const Searched: Story = {
  render: dialog,
  play: async () => {
    await userEvent.type(
      await takingClicks(screen.findByRole("searchbox", { name: "Search the examples" })),
      "animation",
    );
    await screen.findByText("Add some animation to my site.");
  },
};
