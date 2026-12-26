import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { reason } from "@webforge/i18n";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { EditPanelField } from "./edit-panel-types.js";
import { FieldStory, fieldStoryFrame } from "./field-story.js";

/** A choice from a short list, as a native select (SelectField). */
const field = {
  name: "alignment",
  kind: "select",
  label: "Alignment",
  group: "style",
  value: "centre",
  options: [
    { label: "Left", value: "left" },
    { label: "Centre", value: "centre" },
    { label: "Right", value: "right" },
  ],
} satisfies EditPanelField;

const meta = {
  title: "Edit/Fields/Select",
  component: FieldStory,
  args: { heading: "Section", field },
  decorators: [fieldStoryFrame],
} satisfies Meta<typeof FieldStory>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The right column at its narrowest, where a select is too narrow for a long choice. */
const narrowest =
  (height: "h-40" | "h-80"): Decorator =>
  (Story) => (
    <div className={`${height} w-48 bg-panel`}>
      <Story />
    </div>
  );

/** Points at the select named `label`, cut short, and waits for its tooltip to say `choice`. */
async function showsWhole(canvasElement: HTMLElement, label: string, choice: string) {
  const select = within(canvasElement).getByRole("combobox", { name: label });
  // Measured as cut, once it's laid out: its tooltip says the choice whole.
  await waitFor(() => expect(select).toHaveAttribute("data-tooltip-text", choice), {
    timeout: 5000,
  });
  // Pointed at, as the other stories open a tooltip: a script's Tab isn't the keyboard's focus
  // (`:focus-visible`) to the browser, so focus would open it on some runs and not others.
  await userEvent.hover(select);
  const tooltip = await within(canvasElement.ownerDocument.body).findByRole(
    "tooltip",
    {},
    { timeout: 5000 },
  );
  await expect(tooltip).toHaveTextContent(choice);
}

/** The chosen option. */
export const Default: Story = {};

/** Can't be changed now: shown greyed out, and Tab skips it. */
export const Disabled: Story = {
  args: {
    field: { ...field, disabled: true, disabledReason: reason("shell.disabled.layoutLocked") },
  },
};

/** Its value isn't acceptable: the message below it, which the control is described by. */
export const WithError: Story = {
  args: { field: { ...field, error: "Choose how the text lines up" } },
};

/** Seen on Mobile, with a value set for Mobile only: the accent dot beside its label (UX-19). */
export const Overridden: Story = {
  args: {
    field: { ...field, responsive: true, overridden: true, changed: true },
    device: "Mobile",
  },
};

/**
 * In the right column at its narrowest, too narrow for its choice: it ends in an ellipsis, and
 * shows whole in a tooltip, here opened by pointing at it (#1781).
 */
export const CutShort: Story = {
  decorators: [narrowest("h-40")],
  args: {
    field: {
      name: "colors",
      kind: "select",
      label: "Colours",
      group: "style",
      value: "page",
      options: [
        { label: "Page colours", value: "page" },
        { label: "Reversed", value: "inverse" },
      ],
    },
  },
  play: ({ canvasElement }) => showsWhole(canvasElement, "Colours", "Page colours"),
};

/**
 * Off, and too narrow for its choice (#2049): pointing at it still shows the choice whole, and only
 * that, as the line under it says why it's off.
 */
export const DisabledCutShort: Story = {
  // Tall enough for the line under it.
  decorators: [narrowest("h-80")],
  args: {
    field: {
      name: "hoverEasing",
      kind: "select",
      label: "Movement",
      group: "style",
      value: "gentle",
      options: [
        { label: "Smooth", value: "smooth" },
        { label: "Gentle stop", value: "gentle" },
      ],
      disabled: true,
      disabledReason: reason("shell.disabled.layoutLocked"),
    },
  },
  play: ({ canvasElement }) => showsWhole(canvasElement, "Movement", "Gentle stop"),
};
