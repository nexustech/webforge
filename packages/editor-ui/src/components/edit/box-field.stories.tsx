import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import type { EditPanelField } from "./edit-panel-types.js";
import { EditorLevelProvider } from "./editor-level.js";
import { FieldStory, fieldStoryFrame } from "./field-story.js";

const tokens = ["None", "S", "M", "L", "XL"].map((label) => ({
  label,
  value: label.toLowerCase(),
}));
// Above and below only, so the field and its message fit the frame.
const sides = ["Top", "Bottom"].map((label) => ({
  label,
  value: label.toLowerCase(),
}));

/** A spacing token per side, or one for every side (BoxField, 1.32). */
const field = {
  name: "padding",
  kind: "box",
  label: "Padding",
  group: "style",
  value: { top: "l", bottom: "s" },
  options: tokens,
  sides,
} satisfies EditPanelField;

const meta = {
  title: "Edit/Fields/Box",
  component: FieldStory,
  args: { heading: "Section", field },
  decorators: [fieldStoryFrame],
} satisfies Meta<typeof FieldStory>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Different sizes above and below, so a row per side. */
export const Default: Story = {};

/** Can't be changed now: shown greyed out, and Tab skips it. */
export const Disabled: Story = { args: { field: { ...field, disabled: true } } };

/** Its value isn't acceptable: the message below it, which the control is described by. */
export const WithError: Story = {
  args: { field: { ...field, error: "Use the same padding above and below" } },
};

/** Seen on Mobile, with a value set for Mobile only: the accent dot beside its label (UX-19). */
export const Overridden: Story = {
  args: {
    field: { ...field, responsive: true, overridden: true, changed: true },
    device: "Mobile",
  },
};

/** Advanced mode (F-ED-11), where a side also takes px (C4a). */
const advanced: Decorator = (Story) => (
  <EditorLevelProvider level="advanced">
    <Story />
  </EditorLevelProvider>
);

/** Every side in px, in Simple mode: a pressed Custom, with no px (UI rules §8.3, #1830). */
export const CustomInSimpleMode: Story = {
  args: { field: { ...field, value: { top: 20, bottom: 20 } } },
};

/** Every side in px, in Advanced mode: Custom names the px, and the px field holds it (C4a). */
export const PxInAdvancedMode: Story = {
  decorators: [advanced],
  args: { field: { ...field, value: { top: 20, bottom: 20 } } },
};

/** A px it doesn't take, typed in Advanced mode: the field says how to put it right (§8.1). */
export const PxOutOfRange: Story = {
  decorators: [advanced],
  args: { field: { ...field, value: { top: "m", bottom: "m" } } },
  play: async ({ canvasElement }) => {
    const input = canvasElement.querySelector<HTMLInputElement>('input[inputmode="numeric"]');
    if (input === null) throw new Error("No px field");
    // As typed: React hears the value through the input event.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "401");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    for (let tries = 0; tries < 50; tries++) {
      if (input.getAttribute("aria-invalid") === "true") return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("It never said so");
  },
};
