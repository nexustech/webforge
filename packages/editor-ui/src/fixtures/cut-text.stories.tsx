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

/**
 * Squeezed to 1 px by its row, with a tooltip that shows it whole: it fails, as nothing of it can
 * be read where it stands (#1880).
 */
export const SqueezedWithTooltip: Story = {
  render: () => (
    <div className="flex w-40">
      <span className="w-[calc(100%-1px)] shrink-0" />
      <WithTooltip tooltip={LONG} whenCut>
        <button type="button" className="min-w-0 truncate">
          {LONG}
        </button>
      </WithTooltip>
    </div>
  ),
};

/** For screen readers only (`sr-only`): left out. */
export const VisuallyHidden: Story = {
  render: () => <p className="sr-only">{LONG}</p>,
};

/** Clipped away as cmdk hides its label (`clip: rect(0, 0, 0, 0)`): left out. */
export const ClippedAway: Story = {
  render: () => (
    <p
      className="absolute -m-px size-px overflow-hidden border-0 p-0 whitespace-nowrap"
      style={{ clip: "rect(0, 0, 0, 0)" }}
    >
      {LONG}
    </p>
  ),
};

/** Cut, and masked away whole by a `clip-path` that shows none of it: left out. */
export const MaskedAway: Story = {
  render: () => (
    <p className="w-40 truncate" style={{ clipPath: "inset(50%)" }}>
      {LONG}
    </p>
  ),
};

/** Cut, with a `clip-path` that shows part of it, and no tooltip: it fails, as part is shown. */
export const PartlyMasked: Story = {
  render: () => (
    <p className="w-40 truncate" style={{ clipPath: "inset(0 25% 0 0)" }}>
      {LONG}
    </p>
  ),
};

/**
 * Cut with an ellipsis, and cut again by the list round it, which is narrower, with no tooltip: it
 * fails (#1887), as a breadcrumb's step did.
 */
export const ClippedByItsList: Story = {
  render: () => (
    <ol className="flex w-20 overflow-x-clip">
      <li className="shrink-0">
        <button type="button" className="w-40 truncate">
          {LONG}
        </button>
      </li>
    </ol>
  ),
};

/** The same, with a tooltip that shows it whole: it passes. */
export const ClippedByItsListWithTooltip: Story = {
  render: () => (
    <ol className="flex w-20 overflow-x-clip">
      <li className="shrink-0">
        <WithTooltip tooltip={LONG} whenCut>
          <button type="button" className="w-40 truncate">
            {LONG}
          </button>
        </WithTooltip>
      </li>
    </ol>
  ),
};

/** Cut by a list narrower than its first letter and the ellipsis: squeezed, so it fails. */
export const ClippedToALetter: Story = {
  render: () => (
    <ol className="flex w-1 overflow-x-clip">
      <li className="shrink-0">
        <WithTooltip tooltip={LONG} whenCut>
          <button type="button" className="w-40 truncate">
            {LONG}
          </button>
        </WithTooltip>
      </li>
    </ol>
  ),
};

/** On one line in a box that scrolls sideways: its overflow can be scrolled to, so it passes. */
export const InAScrollArea: Story = {
  render: () => (
    <div className="w-20 overflow-x-auto">
      <p className="whitespace-nowrap">{LONG}</p>
    </div>
  ),
};

/** Slid wholly out of the box that clips it, as a closed drawer's text is: left out. */
export const SlidOutOfSight: Story = {
  render: () => (
    <div className="w-40 overflow-hidden">
      <p className="translate-x-[200%] whitespace-nowrap">{LONG}</p>
    </div>
  ),
};
