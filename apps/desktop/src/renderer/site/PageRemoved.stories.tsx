import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { tellPageRemoved } from "./page-removed-notice.js";

// What the person is told when a page is removed while its Page Settings are open (#3126).
const meta = {
  title: "Shell/Page removed",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing was typed in it. */
export const NothingTyped: Story = noticeStory(
  () => tellPageRemoved("About", false, Number.POSITIVE_INFINITY),
  t("pageSettings.pageRemoved", { page: "About" }),
);

/** Something was: it says so, and stays until it's closed. */
export const SomethingTyped: Story = noticeStory(
  () => tellPageRemoved("About", true),
  t("pageSettings.pageRemovedTyped", { page: "About" }),
);
