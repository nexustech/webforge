import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import { sayCancelUnsure } from "./publish-flow.js";

// What a publish says once it's over, where no dialog shows it (#3144).
const meta = {
  title: "Shell/Publish notices",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A publish cancelled then, and Netlify couldn't be asked whether that was in time (#3144). */
export const CancelUnsure: Story = noticeStory(() => {
  sayCancelUnsure("netlify");
}, /cancelled in time/);
