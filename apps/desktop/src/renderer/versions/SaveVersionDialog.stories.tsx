import type { Meta, StoryObj } from "@storybook/react-vite";
import { takingClicks } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { userEvent, within } from "storybook/test";
import { dialogStory } from "../testing/stories.js";
import { SaveVersionDialog } from "./SaveVersionDialog.js";

// Save Version (4.6), which main saves while it stays open (#3162). Nothing is saved here.
const meta = { title: "Dialogs/Save Version" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** A version that couldn't be saved: why, beside the buttons, with its name still typed. */
export const Refused: Story = {
  ...dialogStory(() => (
    <SaveVersionDialog
      open
      onClose={() => undefined}
      save={async () => t("versionHistory.saveFailed")}
    />
  )),
  play: async ({ canvasElement }) => {
    const dialog = within(canvasElement.ownerDocument.body);
    await userEvent.type(
      await takingClicks(dialog.findByLabelText(t("versionHistory.saveDialog.name"))),
      "Before the winter menu",
    );
    await userEvent.click(
      dialog.getByRole("button", { name: t("versionHistory.saveDialog.confirm") }),
    );
    await dialog.findByRole("alert");
  },
};
