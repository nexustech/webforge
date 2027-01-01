import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import { tellCanvasOutdated } from "./canvas-styles-notice.js";
import { createSiteCssStatus } from "./site-css.js";

// What the canvas says when it shows a page with older styles than the site's (#3162).
const meta = {
  title: "Editor/Canvas styles notice",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The last changes' styles couldn't be made: it stays until they are, or it's closed. */
export const Outdated: Story = noticeStory(() => {
  const status = createSiteCssStatus();
  tellCanvasOutdated(status);
  status.outdated.setState(true, true);
}, /may not look right here yet/);
