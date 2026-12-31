import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster } from "@webforge/editor-ui";
import { noticeStory } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { tellLinkNotSaved } from "../links/index.js";
import { tellNotUsed } from "./rewrite-notice.js";

// What the person is told when an AI app changed a text under Rewrite… or Link… (#3104).
const meta = {
  title: "Shell/Text changed",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A suggestion that wasn't used, kept here until it's copied or the notice is closed. */
export const SuggestionNotUsed: Story = noticeStory(
  () => tellNotUsed("Open daily, 9am to 5pm.", async () => null),
  t("assistant.rewrite.textChanged"),
);

/** A link that wasn't saved. */
export const LinkNotSaved: Story = noticeStory(
  () => tellLinkNotSaved(Number.POSITIVE_INFINITY),
  t("link.textChanged"),
);
