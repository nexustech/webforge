import type { Meta, StoryObj } from "@storybook/react-vite";
import { t } from "@webforge/i18n";
import { userEvent, within } from "storybook/test";
import { fakeFonts } from "../../testing/fake-fonts.js";
import { FontField } from "./FontField.js";

const FONTS = fakeFonts();

const meta = {
  title: "Edit/Fields/Font",
  component: FontField,
  args: {
    id: "field-font",
    labelId: "field-font-label",
    field: { kind: "font", label: "Headings" },
    value: { family: "Playfair Display", fallback: "serif" },
    onChange: () => undefined,
    onCommit: () => undefined,
    fonts: () => FONTS,
  },
  // As in the Theme tab: its label above, in the right column's width.
  render: (args) => (
    <div className="flex w-60 flex-col gap-1 border border-border-strong bg-panel p-2">
      <span id="field-font-label" className="text-xs text-muted-foreground">
        Headings
      </span>
      <FontField {...args} />
    </div>
  ),
} satisfies Meta<typeof FontField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A font chosen: its name, in itself. */
export const Chosen: Story = {};

/** No font yet. */
export const Empty: Story = { args: { value: null } };

/** The font picker, on the font chosen, with its sample text. */
export const Picker: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button"));
  },
};

/** The picker when the computer's fonts couldn't be read (#3138): the bundled ones, and that said. */
export const PickerListFailed: Story = {
  args: {
    fonts: () => ({ ...FONTS, list: () => Promise.reject(new Error("The fonts can't be read")) }),
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button"));
    await within(document.body).findByText(t("fonts.picker.listFailed"));
  },
};

/** *Browse all fonts* listed: the fonts there are to download, under To download. */
export const Browsed: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button"));
    const picker = within(document.body).getByRole("dialog", { name: t("fonts.picker.title") });
    await userEvent.click(within(picker).getByRole("button", { name: t("fonts.browse") }));
    await within(picker).findByText(/more fonts? to download/);
    await userEvent.click(
      within(picker).getByRole("button", { name: t("fonts.category.toDownload") }),
    );
  },
};
