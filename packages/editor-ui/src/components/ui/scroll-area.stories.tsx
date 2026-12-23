import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { ScrollArea, ScrollBar } from "./scroll-area.js";
import { WithTooltip } from "./tooltip.js";

const meta = {
  title: "Base/ScrollArea",
  component: ScrollArea,
} satisfies Meta<typeof ScrollArea>;

export default meta;
type Story = StoryObj<typeof meta>;

const STEPS = Array.from({ length: 30 }, (_, index) => `Edited Heading text ${index + 1}`);

export const UndoSteps: Story = {
  render: () => (
    <ScrollArea type="always" className="h-48 w-64 border border-border-strong bg-panel">
      <ol className="p-1">
        {STEPS.map((step) => (
          <li key={step} className="flex h-6 items-center px-2 text-xs">
            {step}
          </li>
        ))}
      </ol>
    </ScrollArea>
  ),
};

const LONG = "Changed Site Settings: General, Contact & hours and Search";

/** The scroll area round `element`'s viewport. */
const viewportOf = (element: Element) => {
  const viewport = element.closest("[data-slot=scroll-area-viewport]");
  if (viewport === null) throw new Error("Not in a scroll area");
  return viewport;
};

/**
 * A row whose label is longer than the area is wide ends in an ellipsis at its edge, rather than
 * running past it to be clipped mid-letter (#2707): the content is the viewport's width.
 */
export const LongRowCutShort: Story = {
  render: () => (
    <ScrollArea type="always" className="h-24 w-64 border border-border-strong bg-panel">
      <ol className="p-1">
        {["Added Hero", LONG, "Edited Hero title"].map((step) => (
          <li key={step} className="flex h-6 items-center px-2 text-xs">
            <WithTooltip tooltip={step} whenCut>
              <span className="truncate">{step}</span>
            </WithTooltip>
          </li>
        ))}
      </ol>
    </ScrollArea>
  ),
  play: async ({ canvasElement }) => {
    const label = within(canvasElement).getByText(LONG);
    const viewport = viewportOf(label);
    // Cut, with its ellipsis inside the area rather than past its edge.
    await expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    await expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
      viewport.getBoundingClientRect().right,
    );
    await expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth);
  },
};

const WIDE = "A row laid out wider than the area, which scrolls sideways to show the rest";

/** Content wider than the area still scrolls sideways under a horizontal bar (#2707). */
export const ScrollsSideways: Story = {
  render: () => (
    <ScrollArea type="always" className="h-24 w-64 border border-border-strong bg-panel">
      <p className="m-0 w-[32rem] p-2 text-xs">{WIDE}</p>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  ),
  play: async ({ canvasElement }) => {
    const viewport = viewportOf(within(canvasElement).getByText(WIDE));
    await expect(viewport.scrollWidth).toBeGreaterThan(viewport.clientWidth);
    viewport.scrollLeft = 40;
    await expect(viewport.scrollLeft).toBeGreaterThan(0);
    viewport.scrollLeft = 0;
  },
};
