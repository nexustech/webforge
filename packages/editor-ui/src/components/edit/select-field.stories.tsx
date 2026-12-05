import type { Meta, StoryObj } from "@storybook/react-vite";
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

/** The chosen option. */
export const Default: Story = {};

/** Can't be changed now: shown greyed out, and Tab skips it. */
export const Disabled: Story = { args: { field: { ...field, disabled: true } } };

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
 * shows whole in a tooltip, here opened by the keyboard's focus (#1781).
 */
export const CutShort: Story = {
  decorators: [
    (Story) => (
      <div className="h-40 w-48 bg-panel">
        <Story />
      </div>
    ),
  ],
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
  play: async ({ canvasElement }) => {
    const select = canvasElement.querySelector("select");
    if (select === null) throw new Error("No select");
    for (let tries = 0; tries < 50; tries++) {
      if (select.getAttribute("data-tooltip-text") !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (select.getAttribute("data-tooltip-text") !== "Page colours") {
      throw new Error("Its choice wasn't cut, or has no tooltip");
    }
    select.focus();
    for (let tries = 0; tries < 50; tries++) {
      if (document.querySelector('[data-slot="tooltip-content"]') !== null) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("The tooltip never opened on focus");
  },
};
