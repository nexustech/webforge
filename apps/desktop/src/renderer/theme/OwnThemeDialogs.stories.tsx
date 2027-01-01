import type { Meta, StoryObj } from "@storybook/react-vite";
import { takingClicks } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { userEvent, within } from "storybook/test";
import type { OwnThemes } from "../editor/own-themes.js";
import { dialogStory } from "../testing/stories.js";
import { ownThemesForTest } from "../testing/theme-fixtures.js";
import { OwnThemeDialogs } from "./OwnThemeDialogs.js";

// My themes' questions (2.23, PH2-17), each open, on a new site's theme.
const meta = { title: "Dialogs/My themes" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** My themes with nothing kept, asking `ask`. */
const asking = (ask: (themes: OwnThemes) => void): Story =>
  dialogStory((session) => {
    const ownThemes = ownThemesForTest();
    ask(ownThemes);
    return (
      <OwnThemeDialogs ownThemes={ownThemes} site={session.history.document.getState().theme} />
    );
  });

/**
 * Theme Studio's Rename: the person's own version of a built-in theme, saved without asking under
 * its default name at its first change (LF-15), renamed here.
 */
export const Rename: Story = asking((themes) => {
  void themes.askName({
    title: t("theme.own.renameTitle"),
    initial: t("theme.own.defaultName", { name: "Light" }),
    confirm: t("theme.own.renameButton"),
  });
});

/** Theme Studio's New theme: what it starts from, and its name. */
export const NewTheme: Story = asking((themes) => {
  void themes.askNew();
});

/** Deleting one the site uses: the site keeps its copy. */
export const DeleteInUse: Story = asking((themes) => {
  void themes.confirmDelete("Bakery", true);
});

/** A rename that couldn't be kept (#3162): said beside the buttons, with the new name still typed. */
export const RenameRefused: Story = {
  ...asking((themes) => {
    void themes.askName({
      title: t("theme.own.renameTitle"),
      initial: "Rosa's Bakery, in the winter",
      confirm: t("theme.own.renameButton"),
      save: async () => t("theme.own.renameFailed"),
    });
  }),
  play: async ({ canvasElement }) => {
    const dialog = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await takingClicks(dialog.findByRole("button", { name: t("theme.own.renameButton") })),
    );
    await dialog.findByRole("alert");
  },
};
