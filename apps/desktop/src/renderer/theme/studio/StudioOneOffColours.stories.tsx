import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { inAdvancedMode } from "@webforge/editor-ui/simple-mode";
import type { OwnColor } from "@webforge/model";
import { siteWideForTest } from "../../testing/fixtures.js";
import { StudioOneOffColours } from "./StudioOneOffColours.js";

// Theme Studio's Colours outside your theme (5.32, TC-4): every one-off the site uses, where, and
// what can be done with each.

const SKY: OwnColor = { id: "csky", name: "Harbour blue", color: { l: 0.62, c: 0.14, h: 240 } };

const meta = {
  title: "Dialogs/Theme Studio/Colours outside your theme",
  component: StudioOneOffColours,
  args: {
    colours: [],
    own: [SKY],
    nearest: () => SKY,
    onAdd: () => Promise.resolve(true),
    onUseNearest: () => undefined,
    onShow: () => undefined,
    saving: siteWideForTest(),
  },
  render: (args) => (
    <div className="w-[44rem] bg-panel p-3">
      <StudioOneOffColours {...args} />
    </div>
  ),
} satisfies Meta<typeof StudioOneOffColours>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One-offs in use, the most used first, each with where it's used: numbered in Simple mode (#1738). */
export const Some: Story = {
  args: {
    colours: [
      {
        hex: "#1f6feb",
        uses: [
          { key: "a", where: "Heading on “Home”", canShow: true },
          { key: "b", where: "Button in the Header", canShow: true },
          { key: "c", where: "Icon list in the shared section “Opening hours”", canShow: false },
        ],
      },
      { hex: "#c0392b", uses: [{ key: "d", where: "Text on “About”", canShow: true }] },
    ],
  },
};

/** The same in Advanced mode: each named by its hex code (#1738). */
export const SomeAdvanced: Story = { ...Some, decorators: [inAdvancedMode] };

/** None: the site uses its theme's colours only. */
export const None: Story = {};

/**
 * Add to Your Colours pressed while a version of the site is saved first (#1949, #2011): off, saying
 * why, with the spinner and its words once a second has passed, as a colour field does.
 */
export const AddingWhileSavingFirst: Story = {
  args: {
    ...Some.args,
    saving: { savingFirst: () => true, subscribe: () => () => undefined },
    onAdd: () => new Promise<boolean>(() => undefined),
  },
  play: async ({ canvasElement }) => {
    const buttons = () => [...canvasElement.querySelectorAll<HTMLButtonElement>("button")];
    buttons()
      .find((button) => button.textContent === "Add to Your Colours…")
      ?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    canvasElement.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS + 200));
  },
};
