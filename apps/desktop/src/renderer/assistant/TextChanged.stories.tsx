import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toaster, toast } from "@webforge/editor-ui";
import { StoryToaster } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { useEffect } from "react";
import { screen } from "storybook/test";
import { tellNotUsed } from "./rewrite-notice.js";

/** A notice put up as the dialog over the text closes, which stays for the screenshot. */
function Showing({ show }: { readonly show: () => void }) {
  useEffect(() => {
    show();
    return () => {
      toast.dismiss();
    };
  }, [show]);
  return null;
}

// What the person is told when an AI app changed a text under Rewrite… or Link… (#3104).
const meta = {
  title: "Shell/Text changed",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

const story = (show: () => void, words: string): Story => ({
  render: (_args, { globals }) => (
    <div className="h-60">
      <StoryToaster globals={globals} />
      <Showing show={show} />
    </div>
  ),
  play: async () => {
    await screen.findByText(words);
  },
});

/** A suggestion that wasn't used, kept here until it's copied or the notice is closed. */
export const SuggestionNotUsed: Story = story(
  () => tellNotUsed("Open daily, 9am to 5pm.", async () => null),
  t("assistant.rewrite.textChanged"),
);

/** A link that wasn't saved, in the words `tellLinkNotSaved` uses. */
export const LinkNotSaved: Story = story(
  () => toast(t("link.textChanged"), { duration: Number.POSITIVE_INFINITY }),
  t("link.textChanged"),
);
