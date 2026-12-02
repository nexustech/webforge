import type { Meta, StoryObj } from "@storybook/react-vite";
import { WithTooltip } from "../components/ui/tooltip.js";

// Stories for e2e/visual/stories.spec.ts's self-test of its cut-text check (#1865): it checks
// that the suite fails text cut short with no tooltip, and passes the same text with one, or
// when it fits. `fails-on-purpose` keeps them out of the suite's other checks, and `!dev` out of
// the sidebar. Not shown in the app, so their text isn't translated.

/** Too long for the 10 rem box each story shows it in. Keep in step with stories.spec.ts. */
const LONG = "Boiler Servicing, Repairs and Emergency Callouts Across Town";

const meta = {
  title: "Tests/Cut text",
  tags: ["fails-on-purpose", "!dev"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** Cut with an ellipsis, with no tooltip: the one that fails. */
export const CutWithNoTooltip: Story = {
  render: () => <p className="w-40 truncate">{LONG}</p>,
};

/** The same, with a tooltip that shows it whole while it's cut. */
export const CutWithTooltip: Story = {
  render: () => (
    <WithTooltip tooltip={LONG} whenCut>
      <p className="w-40 truncate">{LONG}</p>
    </WithTooltip>
  ),
};

/** Cut inside a button that has the tooltip. */
export const CutInItsControl: Story = {
  render: () => (
    <WithTooltip tooltip={LONG} whenCut>
      <button type="button" className="flex w-40">
        <span className="truncate">{LONG}</span>
      </button>
    </WithTooltip>
  ),
};

/** Cut, with a tooltip that says something else (a button's action): it fails (#1731). */
export const CutWithAnotherTooltip: Story = {
  render: () => (
    <WithTooltip tooltip="Open this site">
      <button type="button" className="flex w-40">
        <span className="truncate">{LONG}</span>
      </button>
    </WithTooltip>
  ),
};

/** Cut by its parent, the text in a child of its own, with no tooltip: it fails (#1731). */
export const CutInAChild: Story = {
  render: () => (
    <div className="w-40 truncate">
      <span>{LONG}</span>
    </div>
  ),
};

/** Wide enough: nothing cut. */
export const Fits: Story = {
  render: () => <p className="w-[60rem] truncate">{LONG}</p>,
};
