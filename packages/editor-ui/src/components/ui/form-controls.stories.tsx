import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { Checkbox } from "./checkbox.js";
import { Input } from "./input.js";
import { Select } from "./select.js";
import { Textarea } from "./textarea.js";

/**
 * The editor's form controls (#2000): what every field, dialog and panel draws its inputs, selects
 * and checkboxes with. A select whose choice is cut shows it whole in a tooltip: the Select field's
 * `CutShort` story opens one.
 */
const meta = {
  title: "Base/Form controls",
  component: Input,
  decorators: [
    (Story) => (
      <div className="grid w-80 gap-3 bg-panel p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One line and several, at rest, with an error, and disabled. */
export const Inputs: Story = {
  render: () => (
    <>
      <Input aria-label="Business name" defaultValue="Rosie's Bakery" />
      <Input aria-label="Email" placeholder="you@example.com" />
      <Input aria-label="Phone" aria-invalid defaultValue="01632 96" />
      <Input aria-label="Website address" disabled defaultValue="rosies-bakery.example" />
      <Textarea aria-label="Postal address" defaultValue={"12 High Street\nLittle Melton"} />
    </>
  ),
};

const LONG =
  "We bake bread, cakes and pastries every morning from 5am, and we're open Tuesday to Saturday, " +
  "7am to 4pm. We make celebration cakes to order, with two weeks' notice, and we can do " +
  "gluten-free and vegan versions of most of them.";

/**
 * Growing with its text (#2648): empty and one line keep their rows; a long text grows the box to
 * where its caller stops it, here 6rem, past which it scrolls inside itself.
 */
export const TextareasThatGrow: Story = {
  render: () => (
    <>
      <Textarea aria-label="Empty" grow className="max-h-24" placeholder="Ask for a change" />
      <Textarea aria-label="One line" grow className="max-h-24" defaultValue="Open on Sundays" />
      <Textarea aria-label="Long" grow className="max-h-24" defaultValue={LONG} />
    </>
  ),
  play: async ({ canvas }) => {
    const [empty, short, long] = ["Empty", "One line", "Long"].map((name) =>
      canvas.getByRole("textbox", { name }),
    );
    if (empty === undefined || short === undefined || long === undefined) {
      throw new Error("the three boxes aren't drawn");
    }
    // Empty and one line: its three rows. Long: taller, to its limit, then it scrolls.
    await expect(short.offsetHeight).toBe(empty.offsetHeight);
    await expect(long.offsetHeight).toBeGreaterThan(short.offsetHeight);
    await expect(long.offsetHeight).toBeLessThanOrEqual(
      Number.parseFloat(getComputedStyle(long).maxHeight),
    );
    await expect(long.scrollHeight).toBeGreaterThan(long.clientHeight);
  },
};

const SIZES = [
  { label: "Same as theme", value: "" },
  { label: "Small", value: "sm" },
  { label: "Large", value: "lg" },
];

/** At rest, cut short where it's narrow (its tooltip says it whole), grouped, and disabled. */
export const Selects: Story = {
  render: () => (
    <>
      <Select aria-label="Size" options={SIZES} value="sm" onChange={() => undefined} />
      <Select
        aria-label="Size, narrow"
        className="w-24"
        options={SIZES}
        value=""
        onChange={() => undefined}
      />
      <Select
        aria-label="Kind"
        options={[
          { group: "Sections", options: [{ label: "Hero", value: "hero" }] },
          { group: "Elements", options: [{ label: "Button", value: "button" }] },
        ]}
        value="button"
        onChange={() => undefined}
      />
      <Select aria-label="Size, off" options={SIZES} value="lg" disabled />
    </>
  ),
};

/** Off, on, and disabled each way: the label is the box's target too. */
export const Checkboxes: Story = {
  render: () => (
    <>
      <Checkbox label="Include a sitemap" />
      <Checkbox label="Open links in a new tab" defaultChecked />
      <Checkbox label="Ask before publishing" disabled />
      <Checkbox label="Keep old versions" disabled defaultChecked />
    </>
  ),
};
